/**
 * Regras de negócio do Copiloto Comercial IA (fundação — Onda 1). Duas regras estruturais que
 * existem desde já, mesmo sem captura real conectada, porque são as que o pacote de especificação
 * (agents/AGENT_02_SEGURANCA_LGPD.md) trata como não-opcionais:
 *
 *  1. Nunca inicia captura (`startCapture`) sem consentimento concedido ou dispensado — a máquina
 *     de estados de `CopilotoConversationStatus` não deixa `SCHEDULED -> CAPTURING` acontecer com
 *     `consentStatus = PENDING/DECLINED`.
 *  2. Um `CopilotoInsight` com evidência (`evidenceSegmentIds`) só pode referenciar segmentos que
 *     pertencem à MESMA conversa — nunca aceita um id de outra conversa/tenant por engano.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { getRole, getTenantId, getUserId } from '../../../lib/async-context.js';
import { canManageCopilotoIaBitrixMapping } from '../../../lib/auth/authorization.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  AddTranscriptSegmentInput,
  CompleteAudioUploadInput,
  ConversationFilter,
  ConversationStateDTO,
  CopilotoCoachingEvaluationDTO,
  CopilotoConsentRecordDTO,
  CopilotoConversationDetailDTO,
  CopilotoConversationDTO,
  CopilotoConversationSource,
  CopilotoConversationStatus,
  CopilotoCrmEntityType,
  CopilotoCrmFieldSuggestionDTO,
  CopilotoDealHealthSnapshotDTO,
  CopilotoIaRepository,
  CopilotoInsightDTO,
  CopilotoTranscriptSegmentDTO,
  CreateCoachingEvaluationInput,
  CreateConversationInput,
  CreateCrmFieldSuggestionInput,
  CreateDealHealthSnapshotInput,
  CreateInsightInput,
  HandoffSummaryDTO,
  LeadLookupResultDTO,
  NextBestActionDTO,
  RecordConsentInput,
} from '../domain/CopilotoIa.js';
import { cleanLeadLookupQuery } from './leadLookup.js';
import {
  computeWhatsAppResponseTimeStats,
  type WhatsAppResponseTimeStats,
} from './whatsappResponseTime.js';

/** Únicas fontes que não gravam áudio/vídeo — dispensam consentimento explícito de gravação. */
const SOURCES_WITHOUT_RECORDING_CONSENT: readonly CopilotoConversationSource[] = ['MANUAL'];

/** Transições de status permitidas — qualquer outra combinação é rejeitada (409). */
const ALLOWED_TRANSITIONS: Record<CopilotoConversationStatus, CopilotoConversationStatus[]> = {
  SCHEDULED: ['CAPTURING', 'CANCELLED'],
  CAPTURING: ['PROCESSING', 'FAILED', 'CANCELLED'],
  PROCESSING: ['READY', 'FAILED'],
  READY: [],
  FAILED: [],
  CANCELLED: [],
};

function assertTransition(from: CopilotoConversationStatus, to: CopilotoConversationStatus): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      `Transição de status inválida: ${from} -> ${to}. Transições permitidas a partir de ${from}: ${
        ALLOWED_TRANSITIONS[from].join(', ') || '(nenhuma — estado final)'
      }.`,
      409,
    );
  }
}

export interface CopilotoActor {
  userId: string;
  role: string;
}

/**
 * Gestor = RBAC canônico exato (`ADMIN`/`GESTOR`, `src/lib/auth/authorization.ts`):
 * papel minúsculo/com espaços é desconhecido lá e na rota — não vira gestor aqui
 * por normalização local divergente.
 */
function isCopilotoManager(actor: CopilotoActor | undefined): boolean {
  return !!actor && actor.userId.trim() !== '' && canManageCopilotoIaBitrixMapping(actor.role);
}

/**
 * Capacidade explícita dos únicos chamadores internos que processam uma conversa já
 * autorizada/enfileirada (worker de transcrição e ponte de voz). Ausência de ator HTTP,
 * por si só, NÃO concede acesso amplo: um chamador futuro a partir de input externo, ou
 * uma rota que perca o AsyncLocalStorage, cai fail-closed em vez de virar gestor.
 */
const systemActorContext = new AsyncLocalStorage<true>();

export function runWithCopilotoSystemActor<T>(callback: () => Promise<T> | T): Promise<T> | T {
  return systemActorContext.run(true, callback);
}

export function hasCopilotoSystemActor(): boolean {
  return systemActorContext.getStore() === true;
}

export function isCopilotoManagerOrSystemActor(actor: CopilotoActor | undefined): boolean {
  return hasCopilotoSystemActor() || isCopilotoManager(actor);
}

/**
 * Efeito externo (writeback/mapping Bitrix) exige tenant amarrado: o tenant do
 * ALS (autenticado no HTTP / payload do job interno) tem de ser exatamente a
 * organização operada — gestor/system de outro tenant, ou sem tenant, cai
 * fail-closed em vez de confiar só no `organizationId` do argumento.
 */
export function isCopilotoManagerOrSystemActorForOrganization(
  actor: CopilotoActor | undefined,
  organizationId: string,
): boolean {
  return (
    organizationId.trim() !== '' &&
    getTenantId() === organizationId &&
    isCopilotoManagerOrSystemActor(actor)
  );
}

/**
 * Ownership intra-tenant (AUDIT-COPILOTO-20261215): ADMIN/GESTOR veem o tenant;
 * SDR/CLOSER só as conversas que criaram. `createdBy` nulo (legado) não é
 * acessível a operador — fail-closed, sem vazar transcrição alheia.
 */
export function canAccessConversation(
  actor: CopilotoActor | undefined,
  createdBy: string | null,
): boolean {
  if (!actor) return hasCopilotoSystemActor();
  if (isCopilotoManager(actor)) return true;
  return createdBy !== null && createdBy === actor.userId;
}

/** Ator HTTP do AsyncLocalStorage; undefined não é autorização (ver system actor explícito). */
export function currentCopilotoActor(): CopilotoActor | undefined {
  const userId = getUserId()?.trim();
  return userId ? { userId, role: getRole() ?? '' } : undefined;
}

export class CopilotoIaUseCases {
  constructor(private repository: CopilotoIaRepository) {}

  /**
   * Vínculo de CRM (`leadId`/`companyId`/`contactId`) é opcional — capturar uma conversa sem
   * vincular a nada ainda serve a transcrição/resumo/insights de propósito geral; só os recursos
   * que dependem de uma oportunidade específica (Deal Health Score, forecast, churn, sugestão de
   * campo de CRM/writeback) ficam indisponíveis para uma conversa sem `leadId` — o worker de
   * transcrição já trata isso condicionalmente (`if (state.leadId)`), nada aqui precisa mudar por
   * causa disso.
   */
  async createConversation(
    organizationId: string,
    input: CreateConversationInput,
    createdBy?: string,
  ): Promise<CopilotoConversationDTO> {
    if (!currentCopilotoActor() && !hasCopilotoSystemActor()) {
      throw new AppError('Conversa não encontrada.', 404);
    }
    if (input.leadId) {
      // Vínculo a lead alheio criaria conversa sobre carteira de outro operador.
      await this.requireLeadAccess(organizationId, input.leadId);
    }
    if (
      input.companyId &&
      !(await this.repository.companyExists(organizationId, input.companyId))
    ) {
      throw new AppError('Empresa informada não existe nesta organização.', 404);
    }
    if (
      input.contactId &&
      !(await this.repository.contactExists(organizationId, input.contactId))
    ) {
      throw new AppError('Contato informado não existe nesta organização.', 404);
    }
    const consentStatus = SOURCES_WITHOUT_RECORDING_CONSENT.includes(input.source)
      ? 'NOT_REQUIRED'
      : 'PENDING';
    return this.repository.createConversation(organizationId, {
      ...input,
      consentStatus,
      createdBy,
    });
  }

  /** Onda 7 — resolve um Lead a partir de e-mail/URL do Bitrix24/id cru, para a extensão Chrome
   * (busca por nome, quando o texto não é nenhuma das três formas, é `searchLeads` abaixo).
   * `null` quando nada resolve — nunca lança 404, quem chama decide o que fazer (ex.: deixar o
   * usuário colar o id manualmente). */
  async lookupLead(organizationId: string, query: string): Promise<LeadLookupResultDTO | null> {
    const trimmed = cleanLeadLookupQuery(query);
    if (!trimmed) throw new AppError('Informe um e-mail, link do Bitrix24 ou id de Lead.', 400);
    const lead = await this.repository.findLeadByLookup(organizationId, trimmed);
    // Lookup não confirma lead de outro operador do mesmo tenant.
    if (!lead || !(await this.canAccessLead(organizationId, lead.id))) return null;
    return lead;
  }

  /** Busca por nome do Lead/Contato/Company para a extensão Chrome (ver `LeadLookupResultDTO`).
   * Exige ao menos 2 caracteres úteis para não escanear a tabela inteira a cada tecla digitada. */
  async searchLeads(organizationId: string, query: string): Promise<LeadLookupResultDTO[]> {
    const trimmed = cleanLeadLookupQuery(query);
    if (trimmed.length < 2) {
      throw new AppError('Digite ao menos 2 caracteres para buscar por nome.', 400);
    }
    const actor = currentCopilotoActor();
    // SDR/CLOSER: ownership entra na query (antes do take) para a busca retornar até 10
    // próprios mesmo com alheios mais recentes; filtrar depois do limite esvaziava a lista.
    // ADMIN/GESTOR e system actor explícito buscam o tenant; sem ator, sentinel sem dono.
    const ownerUserId = isCopilotoManagerOrSystemActor(actor)
      ? undefined
      : (actor?.userId ?? '__sem_ator__');
    const leads = await this.repository.searchLeadsByName(organizationId, trimmed, 10, ownerUserId);
    const visible = await Promise.all(
      leads.map(async (lead) =>
        (await this.canAccessLead(organizationId, lead.id)) ? lead : null,
      ),
    );
    return visible.filter((lead) => lead !== null);
  }

  async getConversation(
    organizationId: string,
    id: string,
    actor?: CopilotoActor,
  ): Promise<CopilotoConversationDetailDTO> {
    const conversation = await this.repository.getConversationById(organizationId, id);
    // 404 (não 403) para conversa alheia: não confirma existência a outro operador.
    if (
      !conversation ||
      !canAccessConversation(actor ?? currentCopilotoActor(), conversation.createdBy)
    ) {
      throw new AppError('Conversa não encontrada.', 404);
    }
    return conversation;
  }

  async listConversations(
    organizationId: string,
    filter: ConversationFilter,
    actor?: CopilotoActor,
  ): Promise<CopilotoConversationDTO[]> {
    const effectiveActor = actor ?? currentCopilotoActor();
    const scoped = isCopilotoManagerOrSystemActor(effectiveActor)
      ? filter
      : { ...filter, createdBy: effectiveActor?.userId ?? '__sem_ator__' };
    return this.repository.listConversations(organizationId, scoped);
  }

  private async requireState(organizationId: string, id: string) {
    const state = await this.repository.getConversationState(organizationId, id);
    // Ownership intra-tenant em toda mutação/leitura por conversa que passa por aqui
    // (consentimento, captura, áudio, transcrição, insights, sugestões, coaching):
    // ator HTTP do AsyncLocalStorage; worker só com system actor explícito.
    if (!state || !canAccessConversation(currentCopilotoActor(), state.createdBy)) {
      throw new AppError('Conversa não encontrada.', 404);
    }
    return state;
  }

  async recordConsent(
    organizationId: string,
    conversationId: string,
    input: RecordConsentInput,
  ): Promise<CopilotoConsentRecordDTO> {
    await this.requireState(organizationId, conversationId);
    const record = await this.repository.createConsentRecord(organizationId, conversationId, input);
    await this.repository.updateConversationConsentStatus(
      organizationId,
      conversationId,
      input.granted ? 'GRANTED' : 'DECLINED',
    );
    return record;
  }

  async startCapture(organizationId: string, id: string): Promise<CopilotoConversationDTO> {
    const state = await this.requireState(organizationId, id);
    assertTransition(state.status, 'CAPTURING');
    if (state.consentStatus !== 'GRANTED' && state.consentStatus !== 'NOT_REQUIRED') {
      throw new AppError(
        'Não é possível iniciar a captura sem consentimento concedido (ver POST .../consent).',
        400,
      );
    }
    return this.repository.updateConversationStatus(organizationId, id, {
      status: 'CAPTURING',
      startedAt: new Date(),
    });
  }

  async stopCapture(organizationId: string, id: string): Promise<CopilotoConversationDTO> {
    const state = await this.requireState(organizationId, id);
    assertTransition(state.status, 'PROCESSING');
    return this.repository.updateConversationStatus(organizationId, id, {
      status: 'PROCESSING',
      endedAt: new Date(),
    });
  }

  /**
   * Confirma que a conversa existe e está num status onde faz sentido ter um áudio anexado
   * (CAPTURING — upload iniciado antes de `stopCapture`; PROCESSING — upload logo depois). Não
   * gera a URL assinada em si — isso é infraestrutura (`src/lib/storage`), fica no controller,
   * mesmo raciocínio de manter `application/` testável sem depender de S3 real (ver AGENTS.md
   * deste módulo e o comentário equivalente sobre `AuditService.log` no controller).
   */
  async assertCanUploadAudio(organizationId: string, id: string): Promise<ConversationStateDTO> {
    const state = await this.requireState(organizationId, id);
    if (state.status !== 'CAPTURING' && state.status !== 'PROCESSING') {
      throw new AppError(
        `Só é possível anexar áudio durante CAPTURING/PROCESSING (status atual: ${state.status}).`,
        409,
      );
    }
    return state;
  }

  async completeAudioUpload(
    organizationId: string,
    id: string,
    input: CompleteAudioUploadInput,
  ): Promise<CopilotoConversationDTO> {
    await this.assertCanUploadAudio(organizationId, id);
    if (!input.objectKey.trim()) throw new AppError('objectKey vazio.', 400);
    // TENANT-001: `objectKey` vem do cliente (não é regerado aqui) e o único contrato que garante
    // que ele pertence a ESTA organização/conversa é o prefixo gravado no momento em que a URL de
    // upload foi assinada (`requestAudioUploadUrl`, `CopilotoIaController.ts`):
    // `copiloto-ia/{organizationId}/{conversationId}/...`. Sem esta checagem, um cliente
    // malicioso/bugado pode enviar o objectKey de OUTRO tenant e fazer este endpoint anexá-lo à
    // própria conversa, expondo o áudio/transcrição de terceiros. Mesmo raciocínio de escopar por
    // organizationId usado em `leadExists`/`companyExists`/`contactExists` acima — aqui o "registro"
    // é validado por prefixo em vez de lookup em tabela, porque o objectKey não é uma entidade
    // persistida própria.
    const expectedPrefix = `copiloto-ia/${organizationId}/${id}/`;
    if (!input.objectKey.startsWith(expectedPrefix)) {
      throw new AppError('objectKey não pertence a esta organização/conversa.', 403);
    }
    return this.repository.updateConversationAudio(organizationId, id, input);
  }

  async markReady(organizationId: string, id: string): Promise<CopilotoConversationDTO> {
    const state = await this.requireState(organizationId, id);
    assertTransition(state.status, 'READY');
    return this.repository.updateConversationStatus(organizationId, id, { status: 'READY' });
  }

  async markFailed(organizationId: string, id: string): Promise<CopilotoConversationDTO> {
    const state = await this.requireState(organizationId, id);
    assertTransition(state.status, 'FAILED');
    return this.repository.updateConversationStatus(organizationId, id, { status: 'FAILED' });
  }

  async cancel(organizationId: string, id: string): Promise<CopilotoConversationDTO> {
    const state = await this.requireState(organizationId, id);
    assertTransition(state.status, 'CANCELLED');
    return this.repository.updateConversationStatus(organizationId, id, { status: 'CANCELLED' });
  }

  async addTranscriptSegments(
    organizationId: string,
    conversationId: string,
    segments: AddTranscriptSegmentInput[],
  ): Promise<CopilotoTranscriptSegmentDTO[]> {
    const state = await this.requireState(organizationId, conversationId);
    if (state.status !== 'CAPTURING' && state.status !== 'PROCESSING') {
      throw new AppError(
        `Só é possível anexar transcrição durante CAPTURING/PROCESSING (status atual: ${state.status}).`,
        409,
      );
    }
    if (segments.length === 0) {
      throw new AppError('Envie ao menos um segmento de transcrição.', 400);
    }
    for (const segment of segments) {
      if (segment.endMs < segment.startMs) {
        throw new AppError('endMs não pode ser menor que startMs em um segmento.', 400);
      }
      if (!segment.text.trim()) {
        throw new AppError('Segmento de transcrição sem texto.', 400);
      }
    }
    return this.repository.addTranscriptSegments(organizationId, conversationId, segments);
  }

  async createInsight(
    organizationId: string,
    conversationId: string,
    input: CreateInsightInput,
  ): Promise<CopilotoInsightDTO> {
    await this.requireState(organizationId, conversationId);
    if (!input.type.trim()) throw new AppError('Insight sem "type".', 400);
    const evidenceSegmentIds = input.evidenceSegmentIds ?? [];
    if (evidenceSegmentIds.length > 0) {
      const validIds = new Set(
        await this.repository.listTranscriptSegmentIds(organizationId, conversationId),
      );
      const invalid = evidenceSegmentIds.filter((segId) => !validIds.has(segId));
      if (invalid.length > 0) {
        throw new AppError(
          `evidenceSegmentIds inclui segmento(s) que não pertencem a esta conversa: ${invalid.join(', ')}.`,
          400,
        );
      }
    }
    return this.repository.createInsight(organizationId, conversationId, {
      ...input,
      evidenceSegmentIds,
    });
  }

  async listInsights(
    organizationId: string,
    conversationId: string,
  ): Promise<CopilotoInsightDTO[]> {
    await this.requireState(organizationId, conversationId);
    return this.repository.listInsights(organizationId, conversationId);
  }

  async createCrmFieldSuggestion(
    organizationId: string,
    conversationId: string,
    input: CreateCrmFieldSuggestionInput,
  ): Promise<CopilotoCrmFieldSuggestionDTO> {
    await this.requireState(organizationId, conversationId);
    await this.requireSuggestionTargetAccess(organizationId, input.entityType, input.entityId);
    if (!input.fieldCode.trim()) throw new AppError('Sugestão sem "fieldCode".', 400);
    if (!input.suggestedValue.trim()) throw new AppError('Sugestão sem "suggestedValue".', 400);
    return this.repository.createCrmFieldSuggestion(organizationId, conversationId, input);
  }

  private async requireSuggestion(organizationId: string, id: string) {
    const suggestion = await this.repository.getCrmFieldSuggestionById(organizationId, id);
    if (!suggestion) throw new AppError('Sugestão de campo de CRM não encontrada.', 404);
    // Ownership da conversa-mãe: aprovar/rejeitar sugestão alheia = 404, sem gravar.
    try {
      await this.requireState(organizationId, suggestion.conversationId);
      // Alvo também: lead reassinalado após a conversa não pode ser aprovado pelo antigo dono.
      await this.requireSuggestionTargetAccess(
        organizationId,
        suggestion.entityType,
        suggestion.entityId,
      );
    } catch {
      throw new AppError('Sugestão de campo de CRM não encontrada.', 404);
    }
    return suggestion;
  }

  async approveCrmFieldSuggestion(
    organizationId: string,
    id: string,
    approvedBy: string,
  ): Promise<CopilotoCrmFieldSuggestionDTO> {
    const suggestion = await this.requireSuggestion(organizationId, id);
    if (suggestion.status !== 'PENDING') {
      throw new AppError(
        `Só é possível aprovar sugestão PENDING (status atual: ${suggestion.status}).`,
        409,
      );
    }
    return this.repository.updateCrmFieldSuggestionStatus(organizationId, id, {
      status: 'APPROVED',
      approvedBy,
      approvedAt: new Date(),
    });
  }

  async rejectCrmFieldSuggestion(
    organizationId: string,
    id: string,
    approvedBy: string,
  ): Promise<CopilotoCrmFieldSuggestionDTO> {
    const suggestion = await this.requireSuggestion(organizationId, id);
    if (suggestion.status !== 'PENDING') {
      throw new AppError(
        `Só é possível rejeitar sugestão PENDING (status atual: ${suggestion.status}).`,
        409,
      );
    }
    return this.repository.updateCrmFieldSuggestionStatus(organizationId, id, {
      status: 'REJECTED',
      approvedBy,
      approvedAt: new Date(),
    });
  }

  /**
   * Alvo da sugestão CRM: conversa própria não autoriza gravar campo em lead de outro
   * operador (nem entidade de outro tenant). Company/Contact não têm owner no schema —
   * só existência no tenant; LEAD segue requireLeadAccess (SDR/CLOSER só próprio).
   */
  private async requireSuggestionTargetAccess(
    organizationId: string,
    entityType: CopilotoCrmEntityType,
    entityId: string,
  ): Promise<void> {
    if (entityType === 'LEAD') {
      await this.requireLeadAccess(organizationId, entityId);
      return;
    }
    const exists =
      entityType === 'COMPANY'
        ? await this.repository.companyExists(organizationId, entityId)
        : await this.repository.contactExists(organizationId, entityId);
    if (!exists) {
      throw new AppError(
        entityType === 'COMPANY'
          ? 'Empresa informada não existe nesta organização.'
          : 'Contato informado não existe nesta organização.',
        404,
      );
    }
  }

  private async canAccessLead(organizationId: string, leadId: string): Promise<boolean> {
    const actor = currentCopilotoActor();
    if (isCopilotoManagerOrSystemActor(actor)) return true;
    if (!actor) return false;
    return (await this.repository.leadOwnership(organizationId, leadId, actor.userId)) === 'own';
  }

  /** SDR/CLOSER só opera lead próprio; ADMIN/GESTOR e system actor explícito, amplo. */
  private async requireLeadAccess(organizationId: string, leadId: string): Promise<void> {
    const actor = currentCopilotoActor();
    if (isCopilotoManagerOrSystemActor(actor)) {
      if (!(await this.repository.leadExists(organizationId, leadId))) {
        throw new AppError('Lead informado não existe nesta organização.', 404);
      }
      return;
    }
    if (!(await this.canAccessLead(organizationId, leadId))) {
      throw new AppError('Lead informado não existe nesta organização.', 404);
    }
  }

  async recordDealHealthSnapshot(
    organizationId: string,
    input: CreateDealHealthSnapshotInput,
  ): Promise<CopilotoDealHealthSnapshotDTO> {
    if (!Number.isInteger(input.score) || input.score < 0 || input.score > 100) {
      throw new AppError('score precisa ser um inteiro entre 0 e 100.', 400);
    }
    await this.requireLeadAccess(organizationId, input.leadId);
    return this.repository.createDealHealthSnapshot(organizationId, input);
  }

  async listDealHealthSnapshots(
    organizationId: string,
    leadId: string,
  ): Promise<CopilotoDealHealthSnapshotDTO[]> {
    await this.requireLeadAccess(organizationId, leadId);
    return this.repository.listDealHealthSnapshots(organizationId, leadId);
  }

  // ─── Onda 6 — Coaching ────────────────────────────────────────────────

  async recordCoachingEvaluation(
    organizationId: string,
    conversationId: string,
    input: CreateCoachingEvaluationInput,
  ): Promise<CopilotoCoachingEvaluationDTO> {
    await this.requireState(organizationId, conversationId);
    if (
      !Number.isInteger(input.overallScore) ||
      input.overallScore < 0 ||
      input.overallScore > 100
    ) {
      throw new AppError('overallScore precisa ser um inteiro entre 0 e 100.', 400);
    }
    return this.repository.createCoachingEvaluation(organizationId, conversationId, input);
  }

  async getCoachingEvaluation(
    organizationId: string,
    conversationId: string,
  ): Promise<CopilotoCoachingEvaluationDTO | null> {
    await this.requireState(organizationId, conversationId);
    return this.repository.getCoachingEvaluationByConversation(organizationId, conversationId);
  }

  // ─── Onda 6 — Handoff ─────────────────────────────────────────────────
  // Só agrega o que já existe (resumo + insights + Deal Health + coaching) — nenhuma chamada de
  // IA nova. "isComplete"/"missingParts" tornam "handoff incompleto" (AGENT_12 do pacote) um fato
  // checável, não uma impressão subjetiva de quem está lendo.

  async getHandoffSummary(
    organizationId: string,
    conversationId: string,
  ): Promise<HandoffSummaryDTO> {
    const conversation = await this.getConversation(organizationId, conversationId);

    const byType = (type: string) =>
      conversation.insights.filter((insight) => insight.type === type);
    const summaryInsight = byType('resumo')[0] ?? null;

    const latestDealHealth =
      conversation.leadId && (await this.canAccessLead(organizationId, conversation.leadId))
        ? await this.repository.latestDealHealthSnapshot(organizationId, conversation.leadId)
        : null;
    const coachingEvaluation = await this.repository.getCoachingEvaluationByConversation(
      organizationId,
      conversationId,
    );

    const missingParts: string[] = [];
    if (conversation.status !== 'READY') {
      missingParts.push('Transcrição/processamento ainda não concluído.');
    }
    if (!summaryInsight) {
      missingParts.push('Resumo executivo ainda não gerado.');
    }
    if (conversation.leadId && !latestDealHealth) {
      missingParts.push('Deal Health Score ainda não calculado para o Lead vinculado.');
    }

    return {
      conversation,
      summary: summaryInsight?.valueJson ?? null,
      objections: byType('objecao'),
      competitors: byType('concorrente'),
      buyingSignals: byType('buying_signal'),
      complaints: byType('reclamacao'),
      promises: byType('promessa'),
      blockers: byType('bloqueio'),
      latestDealHealth,
      coachingEvaluation,
      isComplete: missingParts.length === 0,
      missingParts,
    };
  }

  // ─── Onda 7 — SLA/tempo de resposta no WhatsApp ──────────────────────────

  /** Só leitura sobre `WhatsAppMessage` já persistida (Baileys) — não envia nem altera mensagem
   * nenhuma. Cálculo determinístico em `whatsappResponseTime.ts`, sem IA. */
  async getWhatsAppResponseTimeStats(
    organizationId: string,
    leadId: string,
  ): Promise<WhatsAppResponseTimeStats> {
    await this.requireLeadAccess(organizationId, leadId);
    const messages = await this.repository.getWhatsAppMessageTimingsForLead(organizationId, leadId);
    return computeWhatsAppResponseTimeStats(messages);
  }

  /**
   * Trilha C.1 — Próxima Melhor Ação (Next Best Action).
   * Consolida a saúde do negócio, tempo de resposta no WhatsApp e sinais de conversa em uma
   * recomendação prescritiva para o closer/SDR em tempo real.
   */
  async getNextBestAction(organizationId: string, leadId: string): Promise<NextBestActionDTO> {
    await this.requireLeadAccess(organizationId, leadId);
    const [dealHealth, timings] = await Promise.all([
      this.repository.latestDealHealthSnapshot(organizationId, leadId),
      this.repository.getWhatsAppMessageTimingsForLead(organizationId, leadId),
    ]);

    const stats = computeWhatsAppResponseTimeStats(timings);
    const healthScore = dealHealth?.score ?? null;

    let slaStatus: 'OK' | 'ALERTA' | 'CRITICO' = 'OK';
    const isCriticalSla =
      stats.hasPendingResponse &&
      stats.pendingSinceMs !== null &&
      stats.pendingSinceMs > 4 * 60 * 60 * 1000;

    if (isCriticalSla) {
      slaStatus = 'CRITICO';
    } else if (stats.hasPendingResponse) {
      slaStatus = 'ALERTA';
    }

    if (stats.hasPendingResponse) {
      return {
        leadId,
        action: 'Responder mensagem pendente do Lead no WhatsApp',
        priority: 'ALTA',
        reason: isCriticalSla
          ? 'Lead aguarda retorno há mais de 4 horas (SLA estourado). Risco crítico de perda por inatividade.'
          : 'Lead enviou mensagem e aguarda resposta. Contato ágil eleva a chance de avanço.',
        suggestedChannel: 'WHATSAPP',
        dealHealthScore: healthScore,
        responseTimeSlaStatus: slaStatus,
      };
    }

    if (healthScore !== null && healthScore < 50) {
      return {
        leadId,
        action: 'Agendar Alinhamento / Reunião de Resgate de Oportunidade',
        priority: 'ALTA',
        reason: `Saúde do negócio em nível de alerta (${healthScore}/100) com objeções pendentes. Recomenda-se alinhamento imediato.`,
        suggestedChannel: 'REUNIAO',
        dealHealthScore: healthScore,
        responseTimeSlaStatus: slaStatus,
      };
    }

    if (healthScore !== null && healthScore >= 75) {
      return {
        leadId,
        action: 'Enviar Proposta Comercial e Fechamento',
        priority: 'ALTA',
        reason: `Negócio com alto engajamento (${healthScore}/100) e sem objeções bloqueantes. Momento ideal para envio da minuta.`,
        suggestedChannel: 'EMAIL',
        dealHealthScore: healthScore,
        responseTimeSlaStatus: slaStatus,
      };
    }

    return {
      leadId,
      action: 'Follow-up de Qualificação e Próximos Passos',
      priority: 'MEDIA',
      reason: 'Manter cadência de comunicação ativa para avançar de estágio no funil.',
      suggestedChannel: 'WHATSAPP',
      dealHealthScore: healthScore,
      responseTimeSlaStatus: slaStatus,
    };
  }
}

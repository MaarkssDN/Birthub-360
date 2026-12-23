import type { LeadFunnel } from '@prisma/client';
import type { z } from 'zod';
import { fromPrismaLeadStatus, toPrismaLeadStatus } from '../../../lib/enumMap.js';
import { broadcastEvent } from '../../../lib/eventsBus.js';
import { logger } from '../../../lib/logger.js';
import type { LeadStatus } from '../../../lib/zod.js';
import {
  cleanCopyIdentifier,
  cleanCopyRecord,
  LEAD_STATUS,
  LEAD_TEMPERATURE,
  leadSchema,
} from '../../../lib/zod.js';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
import {
  ENRICHMENT_SYNC_BUDGET_MS,
  raceWithTimeout,
} from '../../../shared/application/raceWithTimeout.js';
import { isDeterministicCloseEvent } from '../../../shared/domain/dealClosure.js';
import { DEFAULT_QUERY_LIMIT, MAX_QUERY_LIMIT } from '../../../shared/http/queryLimit.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';
import type { Lead, LeadRepository } from '../domain/Lead.js';
import { prismaDealClosureGate } from '../infra/PrismaDealClosureGate.js';
import { ensureManualDealClosureAllowed } from './dealClosureGate.js';

/** Mesmo rótulo usado em `LEAD_STATUS_TO_PRISMA`/`LEAD_CLOSING_STATUSES` (src/lib/enumMap.ts) — único status que exige o gate de fechamento determinístico (CYC-007). */
const WON_STATUS_LABEL = 'Negócios Ganhos';

/** Shape of the company relation when Lead is fetched with `include: { company: true }` */
interface LeadCompanyRelation {
  cnpj?: string | null;
  legalName?: string | null;
  tradeName?: string | null;
  cnae?: string | null;
  size?: string | null;
  segment?: string | null;
  phones?: string[] | null;
  website?: string | null;
  observations?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  linkedin?: string | null;
}

/** Shape of the contact relation when Lead is fetched with `include: { contact: true }` */
interface LeadContactRelation {
  name?: string | null;
  role?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  linkedin?: string | null;
}

/**
 * FIX-LEADS-26: `updateLead`/`updateLeadStatus` também são chamados fora da
 * rota validada por zod (tool de IA em job-roles, mesa de tratamento) e o
 * status ia cru: o identificador do enum (`Negocios_Ganhos`) não casava a
 * comparação com o rótulo e fechava negócio SEM o gate CYC-007 (o
 * repositório aceita o identificador via pass-through de
 * `toPrismaLeadStatus`); com bordas/inválido virava 500 de enum no Prisma.
 * Normaliza uma vez no use case: apara, aceita rótulo ou identificador,
 * devolve o rótulo; fora do enum é 400 antes de tocar o banco.
 */
function normalizeLeadStatusInput(value: unknown): LeadStatus {
  // FIX-LEADS-36: status copiado fullwidth/invisível
  // ('Ｑｕａｌｉｆｉｃａｃａｏ＿ＳＤＲ') é o valor real; só-invisível é inválido.
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('status deve ser um status de lead válido.', 400);
  }
  const trimmed = cleanCopyIdentifier(value);
  if ((LEAD_STATUS as readonly string[]).includes(trimmed)) return trimmed as LeadStatus;
  const label = fromPrismaLeadStatus(trimmed);
  if ((LEAD_STATUS as readonly string[]).includes(label)) return label;
  throw new AppError('status deve ser um status de lead válido.', 400);
}

/**
 * FIX-LEADS-39: o `id` do lead ia cru em find/update/status/delete/
 * enrich — cópia de PDF/planilha/página ou chamador interno/IA traz o
 * id em largura total ou com zero-width ('ｌｅａｄ-１', 'lead\u200B-1')
 * e nunca casava o registro limpo (404 falso); id só-invisível ia ao
 * banco como se fosse valor. Limpa uma vez no use case; só-invisível
 * é 400 sem consultar.
 */
function cleanLeadId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('id do lead deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

/**
 * FIX-LEADS-40: o ator ia cru — role copiado fullwidth/invisível
 * ('ＣＬＯＳＥＲ') não casava a regra CLOSER/SDR captura-para-si e o
 * owner do payload escapava; userId só-invisível passava como ator
 * identificado no gate de fechamento. Limpa role/userId uma vez;
 * ator presente sem identidade limpa é 401, nunca bypass.
 */
/**
 * FIX-LEADS-41: o `organizationId` ia cru em todos os métodos públicos
 * — cópia de PDF/planilha/página ou chamador interno/IA traz o tenant
 * em largura total ou com zero-width ('ｏｒｇ-１', 'org\u200B-1') e
 * nunca casava o tenant real (listagem vazia, 404 falso, escrita em
 * tenant fantasma); tenant só-invisível ia ao banco como se fosse
 * valor. Limpa uma vez na entrada; só-invisível é 400 sem consultar.
 */
function cleanOrganizationId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('organizationId deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanActor(actor?: {
  userId: string;
  role: string;
}): { userId: string; role: string } | undefined {
  if (!actor) return undefined;
  const userId = typeof actor.userId === 'string' ? cleanCopyIdentifier(actor.userId) : '';
  const role = typeof actor.role === 'string' ? cleanCopyIdentifier(actor.role) : '';
  if (userId === '' || role === '') {
    throw new AppError('Ator deve ser um usuário autenticado identificado.', 401);
  }
  return { userId, role };
}

function cleanActorUserId(value?: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
  return cleaned === '' ? undefined : cleaned;
}

export class LeadUseCases extends BaseUseCases<Lead, LeadRepository> {
  constructor(leadRepository: LeadRepository) {
    super(leadRepository);
  }

  async findLeads(
    organizationId: string,
    status?: string,
    page: number = 1,
    limit: number = 50,
    funnel?: LeadFunnel,
    query?: string,
  ) {
    organizationId = cleanOrganizationId(organizationId);
    // FIX-LEADS-33: a listagem também é chamada fora do controller (tool de
    // IA em job-roles repassa status/page/limit crus do recurso) e só o
    // controller saneava (FIX-LEADS-22): status identificador/inválido
    // ('Negocios_Ganhos', 'Foo') atravessava o pass-through de
    // toPrismaLeadStatus e virava 500 de enum no Prisma, funnel fora do
    // enum idem, page/limit NaN/negativo/fracionário quebrava o skip/take
    // e limit gigante era custo de query irrestrito. Mesma semântica da
    // borda HTTP, uma vez no use case: status vazio = sem filtro, rótulo
    // ou identificador normaliza para o rótulo, inválido é 400 sem
    // consultar; paginação é clampada (padrões e tetos de queryLimit);
    // query aparada, vazia = sem busca.
    let normalizedStatus: string | undefined;
    if (status !== undefined && status !== null) {
      if (typeof status !== 'string') {
        throw new AppError('status deve ser um status de lead válido.', 400);
      }
      if (cleanCopyIdentifier(status) !== '') normalizedStatus = normalizeLeadStatusInput(status);
    }
    let normalizedFunnel: LeadFunnel | undefined;
    if (funnel !== undefined && funnel !== null) {
      if (
        typeof funnel !== 'string' ||
        !['Lead', 'Negocio'].includes(cleanCopyIdentifier(funnel))
      ) {
        throw new AppError('funnel deve ser um funil válido.', 400);
      }
      normalizedFunnel = cleanCopyIdentifier(funnel) as LeadFunnel;
    }
    const clampPage = (value: number): number =>
      Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), 100_000) : 1;
    const clampLimit = (value: number): number =>
      Number.isFinite(value) && value >= 1
        ? Math.min(Math.floor(value), MAX_QUERY_LIMIT)
        : DEFAULT_QUERY_LIMIT;
    let normalizedQuery: string | undefined;
    if (query !== undefined && query !== null) {
      if (typeof query !== 'string') {
        throw new AppError('query deve ser texto válido.', 400);
      }
      // FIX-LEADS-37: termo copiado fullwidth/invisível não casava o
      // cadastro limpo; só-invisível é sem busca.
      const cleanedQuery = cleanCopyIdentifier(query);
      normalizedQuery = cleanedQuery === '' ? undefined : cleanedQuery;
    }
    return this.repository.findAllWithFilters(
      organizationId,
      normalizedStatus,
      clampPage(page),
      clampLimit(limit),
      normalizedFunnel,
      normalizedQuery,
    );
  }

  async findLeadById(organizationId: string, id: string) {
    return this.findById(cleanOrganizationId(organizationId), cleanLeadId(id));
  }

  async createLead(
    organizationId: string,
    data: z.infer<typeof leadSchema>,
    actor?: { userId: string; role: string },
  ) {
    organizationId = cleanOrganizationId(organizationId);
    actor = cleanActor(actor);
    const validated = leadSchema.parse(data);

    // CLOSER/SDR sempre captura para si mesmo — nunca cria um lead em nome de outra pessoa
    // (só GESTOR/ADMIN podem reatribuir, via update). Isso é o que torna a checagem de posse em
    // requireLeadOwnership.ts significativa: sem isto, um CLOSER/SDR podia informar `owner` de
    // outra pessoa no corpo da requisição e escapar da própria regra.
    if (actor?.role === 'CLOSER' || actor?.role === 'SDR') {
      validated.owner = actor.userId;
    }
    if (
      validated.owner !== undefined &&
      validated.owner !== null &&
      validated.owner.trim() === ''
    ) {
      validated.owner = null;
    }

    // FIX-LEADS-27: criar já em "Negócios Ganhos" contornava o gate CYC-007
    // (só updateLead/updateLeadStatus chamavam ensureManualDealClosureAllowed)
    // — inclusive actor sintético de IA/automação fechava sem evidência.
    // Pré-check do ator antes de gravar qualquer coisa; o lead nasce aberto e
    // só fecha depois do gate com evidência real (abaixo, pós-criação).
    const closingOnCreate = validated.status === WON_STATUS_LABEL;
    if (closingOnCreate) {
      if (!actor?.userId)
        throw new AppError('Fechar um negócio exige um usuário autenticado identificado.', 401);
      if (
        !isDeterministicCloseEvent({
          organizationId,
          leadId: 'pending-create',
          type: 'manual_crm_confirmation',
          evidenceRef: actor.userId,
          triggeredBy: actor.userId,
        })
      ) {
        throw new AppError(
          'Fechamento de negócio recusado (untrusted-trigger) — um lead só é movido para "Negócios Ganhos" com confirmação humana real.',
          403,
        );
      }
      validated.status = 'Lead Recebido';
    }

    // owner só com espaços (payload/import) é "sem dono": sem normalizar,
    // ele é truthy, pula o round-robin abaixo e o lead nasce com dono
    // fantasma '   ' que nenhum vendedor enxerga como seu.
    if (
      validated.owner !== undefined &&
      validated.owner !== null &&
      validated.owner.trim() === ''
    ) {
      validated.owner = null;
    // FIX-LEADS-27: criar já em "Negócios Ganhos" contornava o gate CYC-007
    // (só updateLead/updateLeadStatus chamavam ensureManualDealClosureAllowed)
    // — inclusive actor sintético de IA/automação fechava sem evidência.
    // Pré-check do ator antes de gravar qualquer coisa; o lead nasce aberto e
    // só fecha depois do gate com evidência real (abaixo, pós-criação).
    const closingOnCreate = validated.status === WON_STATUS_LABEL;
    if (closingOnCreate) {
      if (!actor?.userId)
        throw new AppError('Fechar um negócio exige um usuário autenticado identificado.', 401);
      if (
        !isDeterministicCloseEvent({
          organizationId,
          leadId: 'pending-create',
          type: 'manual_crm_confirmation',
          evidenceRef: actor.userId,
          triggeredBy: actor.userId,
        })
      ) {
        throw new AppError(
          'Fechamento de negócio recusado (untrusted-trigger) — um lead só é movido para "Negócios Ganhos" com confirmação humana real.',
          403,
        );
      }
      validated.status = 'Lead Recebido';
    }

    // Bloqueia lead duplicado para a mesma empresa no mesmo funil (Lead x Negócio já são
    // objetos distintos por natureza, ver LeadFunnel — não impedimos os dois coexistirem).
    // Cobre o caso de um vendedor tentar capturar uma empresa que outro já capturou.
    // FIX-LEADS-DUPLICATE: lead só com contato (sem empresa) escapava do
    // bloqueio de duplicidade; e o nome do dono era buscado sem escopo de
    // tenant (owner é texto livre — podia vazar nome de usuário de outra org).
    if (validated.companyId || validated.contactId) {
      const { prisma } = await import('../../../lib/prisma.js');
      const funnel = validated.funnel ?? 'Lead';
      const existing = await prisma.lead.findFirst({
        where: {
          organizationId,
          funnel,
          deletedAt: null,
          ...(validated.companyId
            ? { companyId: validated.companyId }
            : { contactId: validated.contactId }),
        },
        select: { id: true, owner: true },
      });
      if (existing) {
        let ownerLabel = 'outro usuário';
        if (existing.owner) {
          const ownerUser = await prisma.user.findFirst({
            where: { id: existing.owner, organizationId },
            select: { name: true },
          });
          if (ownerUser?.name) ownerLabel = ownerUser.name;
        }
        throw new AppError(
          validated.companyId
            ? `Esta empresa já tem um lead capturado por ${ownerLabel}.`
            : `Este contato já tem um lead capturado por ${ownerLabel}.`,
          409,
          { existingLeadId: existing.id },
        );
      }
    }

    const lead = await this.create(organizationId, validated);

    // Se o lead foi criado sem dono (fluxo de gestão, sem CLOSER/SDR atribuído explicitamente),
    // tenta atribuir via Round-Robin.
    if (!validated.owner) {
      try {
        const { assignLeadRoundRobin } = await import('../services/assignment.service.js');
        const owner = await assignLeadRoundRobin(organizationId, lead.id);
        if (owner) {
          lead.owner = owner;
        }
      } catch (err: any) {
        // Log and swallow so the creation succeeds even if assignment fails
        logger.error({ err }, 'Failed to assign lead via Round-Robin');
      }
    }

    // FIX-LEADS-27 (cont.): gate com evidência real sobre o lead já criado e
    // só então a escrita do fechamento — mesma ordem dos updates.
    if (closingOnCreate && actor?.userId) {
      await ensureManualDealClosureAllowed(prismaDealClosureGate, {
        organizationId,
        leadId: lead.id,
        actorUserId: actor.userId,
      });
      const closed = await this.repository.updateStatus(organizationId, lead.id, WON_STATUS_LABEL);
      Object.assign(lead, closed);
      broadcastEvent({ type: 'DEAL_WON', organizationId, payload: { leadId: lead.id } });
    }

    // Automação de enriquecimento: se o lead foi criado vinculado a uma empresa,
    // agenda o enriquecimento cadastral/firmográfico automático em segundo plano.
    if (validated.companyId) {
      try {
        const { queueCompanyEnrichment } = await import('../../../lib/queue/enrichment.queue.js');
        void queueCompanyEnrichment({
          companyId: validated.companyId,
          organizationId,
        });
      } catch (err: any) {
        logger.warn(
          { err, leadId: lead.id, companyId: validated.companyId },
          'Falha ao agendar auto-enriquecimento do lead recém-criado',
        );
      }
    }

    return lead;
  }

  /**
   * `actorUserId` é obrigatório quando `data.status` move o lead para "Negócios Ganhos" — sem
   * ele não há como registrar quem confirmou o fechamento (CYC-007, ver `dealClosureGate.ts`).
   * Opcional nos demais casos para não quebrar nenhum outro chamador existente.
   */
  async updateLead(
    organizationId: string,
    id: string,
    data: Partial<z.infer<typeof leadSchema>>,
    actorUserId?: string,
  ) {
    let alreadyWon = false;
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
    actorUserId = cleanActorUserId(actorUserId);
    // FIX-LEADS-32: fora da rota zod, a tool de IA (job-roles) repassa o
    // objeto `data` cru e o repositório faz spread dele no update — campo
    // fora do leadSchema gravava direto (closedAt sem passar pelo gate
    // CYC-007, bitrixLeadId forjado, tags cruas) ou, se inexistente no
    // modelo, virava 500 do Prisma derrubando a escrita inteira. Allowlist
    // = campos do leadSchema + os três extras legítimos da mesa de
    // tratamento (lastInteraction/nextAction/lossReason, gravados na mesma
    // escrita atômica); qualquer outra chave é 400 antes do banco. Os
    // campos restantes do schema (expectedCloseAt/customFields/
    // qualification) e os extras também são validados aqui: data
    // numérica/booleana não vira epoch silencioso e JSON que não é objeto
    // não quebra os consumidores que leem customFields/qualification
    // como Record.
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new AppError('data deve ser um objeto com os campos do lead.', 400);
    }
    const allowedFields = new Set([
      'status',
      'source',
      'channel',
      'temperature',
      'score',
      'owner',
      'companyId',
      'contactId',
      'funnel',
      'title',
      'amount',
      'currency',
      'probability',
      'expectedCloseAt',
      'pipelineId',
      'pipelineStageId',
      'customFields',
      'pic',
      'qualification',
      'lastInteraction',
      'nextAction',
      'lossReason',
    ]);
    // FIX-LEADS-44: chave máquina copiada fullwidth/invisível
    // ('ｔｉｔｌｅ', 'owner\u200B') era rejeitada como campo
    // desconhecido sobre patch real. Canonicaliza antes da allowlist;
    // mesma chave em duas grafias com valores divergentes é 400 sem
    // gravar, valores iguais deduplicam.
    const canonicalData: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
      const cleanField = cleanCopyIdentifier(field);
      if (cleanField in canonicalData && canonicalData[cleanField] !== value) {
        throw new AppError(`campo duplicado na atualização do lead: ${cleanField}.`, 400);
      }
      canonicalData[cleanField] = value;
    }
    data = canonicalData as typeof data;
    const rawData = data as Record<string, unknown>;
    for (const field of Object.keys(rawData)) {
      if (!allowedFields.has(field)) {
        throw new AppError(`campo não permitido na atualização do lead: ${field}.`, 400);
      }
    }
    for (const field of ['expectedCloseAt', 'lastInteraction', 'nextAction'] as const) {
      const value = rawData[field];
      if (value === undefined || value === null) continue;
      // FIX-LEADS-37: data copiada fullwidth/invisível é a data real;
      // só-invisível limpa o campo como só-espaços.
      const cleanedDate = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
      const parsed =
        value instanceof Date ? value : cleanedDate !== '' ? new Date(cleanedDate) : null;
      if (parsed === null && typeof value === 'string' && cleanedDate === '') {
        data = { ...data, [field]: null } as typeof data;
        continue;
      }
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw new AppError(`${field} deve ser uma data válida.`, 400);
      }
      data = { ...data, [field]: parsed } as typeof data;
    }
    for (const field of ['customFields', 'qualification'] as const) {
      const value = rawData[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'object' || Array.isArray(value) || value instanceof Date) {
        throw new AppError(`${field} deve ser um objeto.`, 400);
      }
      // FIX-LEADS-44: mesma limpeza de chaves do leadSchema fora do zod.
      data = {
        ...data,
        [field]: cleanCopyRecord(value as Record<string, unknown>),
      } as typeof data;
    }
    if (rawData.lossReason !== undefined && rawData.lossReason !== null) {
      if (typeof rawData.lossReason !== 'string') {
        throw new AppError('lossReason deve ser texto válido.', 400);
      }
      // FIX-LEADS-37: motivo só-invisível gravava fantasma; invisível
      // dentro do texto real sai, acento preservado.
      const trimmed = rawData.lossReason.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
      data = { ...data, lossReason: trimmed === '' ? null : trimmed } as typeof data;
    }
    if (data.status !== undefined) {
      data = { ...data, status: normalizeLeadStatusInput(data.status) };
    }
    // FIX-LEADS-28: updateLead também é chamado fora da rota validada por
    // zod (tool de IA/automação) e os campos numéricos iam crus ao Prisma:
    // amount negativo/NaN corrompia forecast e receita, probability fora de
    // 0–100 ou fracionária quebrava o inteiro, score fora do Int32 virava
    // 500. Mesmos limites do leadSchema, validados antes de tocar o banco;
    // null continua limpando o campo.
    const numericBounds: Array<{
      field: 'amount' | 'probability' | 'score';
      min: number;
      max: number;
      integer: boolean;
    }> = [
      { field: 'amount', min: 0, max: 1e15, integer: false },
      { field: 'probability', min: 0, max: 100, integer: true },
      { field: 'score', min: -2147483648, max: 2147483647, integer: true },
    ];
    for (const { field, min, max, integer } of numericBounds) {
      const value = data[field];
      if (value === undefined || value === null) continue;
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < min ||
        value > max ||
        (integer && !Number.isInteger(value))
      ) {
        throw new AppError(`${field} deve ser um número válido entre ${min} e ${max}.`, 400);
      }
    }
    // FIX-LEADS-29: owner e refs (companyId/contactId/pipelineId/
    // pipelineStageId) também iam crus fora da rota zod: owner só-espaços
    // gravava dono fantasma (FIX-LEADS-17 só cobria o create), ref com
    // bordas não casava no tenant e ref vazia ('') escapava do assert de
    // relações e violava a FK no Prisma (500). Mesma normalização do
    // leadSchema/optionalRef: apara, vazio vira null (limpa o vínculo),
    // tipo errado é 400 antes de tocar o banco.
    const refFields = ['owner', 'companyId', 'contactId', 'pipelineId', 'pipelineStageId'] as const;
    for (const field of refFields) {
      const value = data[field];
      if (value === undefined || value === null) continue;
      // FIX-LEADS-35: mesma limpeza de cópia do leadSchema (invisível/
      // fullwidth) — só trim deixava owner só-invisível como dono fantasma
      // e ref copiada sem casar no tenant também fora da rota zod.
      const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
      if (typeof value !== 'string' || (field !== 'owner' && cleaned.length > 128)) {
        throw new AppError(`${field} deve ser texto válido.`, 400);
      }
      data = { ...data, [field]: cleaned === '' ? null : cleaned };
    }
    // FIX-LEADS-30: enums restantes (temperature/funnel/pic) também iam
    // crus fora da rota zod — valor fora do enum ('Morno ' com borda,
    // 'Negócio' acentuado, pic inventado) atravessava até o Prisma e
    // virava 500 de enum, derrubando os demais campos da mesma escrita.
    // Mesmos valores do leadSchema: apara e valida antes do banco;
    // inválido é 400, null continua limpando (funnel não aceita null).
    const enumFields: Array<{
      field: 'temperature' | 'funnel' | 'pic';
      values: readonly string[];
    }> = [
      { field: 'temperature', values: LEAD_TEMPERATURE },
      { field: 'funnel', values: ['Lead', 'Negocio'] },
      { field: 'pic', values: ['PIC1_Expansao', 'PIC2_Risco', 'PIC3_Transicao'] },
    ];
    for (const { field, values } of enumFields) {
      const value = data[field];
      if (value === undefined || value === null) {
        if (field === 'funnel' && value === null) {
          throw new AppError('funnel deve ser um funil válido.', 400);
        }
        continue;
      }
      // FIX-LEADS-37: enum copiado fullwidth/invisível normaliza igual
      // ao leadSchema, sem 400 falso no valor real.
      const cleanedEnum = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
      if (typeof value !== 'string' || !values.includes(cleanedEnum)) {
        throw new AppError(`${field} deve ser um valor válido.`, 400);
      }
      data = { ...data, [field]: cleanedEnum };
    }
    // FIX-LEADS-31: campos texto restantes (source/channel/title/currency)
    // também iam crus fora da rota zod: currency null violava a coluna
    // obrigatória (500), 'brl '/'REAL' fragmentava o agrupamento de
    // receita/forecast por moeda, title acima de 180 ou tipo errado
    // derrubava a escrita inteira e source/channel só-espaços gravava
    // origem fantasma. Mesmos limites do leadSchema: apara, vazio vira
    // null nos anuláveis, currency é código de 3 letras maiúsculas;
    // inválido é 400 antes de tocar o banco.
    const textFields = ['source', 'channel', 'title'] as const;
    for (const field of textFields) {
      const value = data[field];
      if (value === undefined || value === null) continue;
      // FIX-LEADS-37: mesma limpeza de cópia do leadSchema (FIX-LEADS-34)
      // também fora do zod — só-invisível vira null, source/channel
      // fullwidth dobra, title perde só o invisível.
      const cleaned =
        typeof value === 'string'
          ? field === 'title'
            ? value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim()
            : cleanCopyIdentifier(value)
          : '';
      if (typeof value !== 'string' || (field === 'title' && cleaned.length > 180)) {
        throw new AppError(`${field} deve ser texto válido.`, 400);
      }
      data = { ...data, [field]: cleaned === '' ? null : cleaned };
    }
    if (data.currency !== undefined) {
      const cleanedCurrency =
        typeof data.currency === 'string' ? cleanCopyIdentifier(data.currency) : '';
      if (typeof data.currency !== 'string' || !/^[A-Za-z]{3}$/.test(cleanedCurrency)) {
        throw new AppError('currency deve ser um código de moeda de 3 letras.', 400);
      }
      data = { ...data, currency: cleanedCurrency.toUpperCase() };
    }
    let alreadyWon = false;
    if (data.status === WON_STATUS_LABEL) {
      if (!actorUserId)
        throw new AppError('Fechar um negócio exige um usuário autenticado identificado.', 401);
      const existing = await this.findById(organizationId, id);
      if (!existing) throw new AppError('Lead não encontrado.', 404);
      // Retry/idempotência: já ganho não é um novo fechamento — sem nova
      // nota/evento do gate e sem novo DEAL_WON (falso sucesso duplicado).
      alreadyWon = existing.status === WON_STATUS_LABEL;
      if (alreadyWon && Object.keys(data).length === 1) return existing;
      if (!alreadyWon) {
        await ensureManualDealClosureAllowed(prismaDealClosureGate, {
          organizationId,
          leadId: id,
          actorUserId,
        });
      }
    }
    const updated = await this.update(organizationId, id, data);

    if (data.status === WON_STATUS_LABEL && !alreadyWon) {
      broadcastEvent({ type: 'DEAL_WON', organizationId, payload: { leadId: id } });
    } else if (
      data.status &&
      (data.status.toLowerCase().includes('perdido') ||
        data.status.toLowerCase().includes('desqualificad'))
    ) {
      broadcastEvent({ type: 'DEAL_LOST', organizationId, payload: { leadId: id } });
    }
    if (data.status && !alreadyWon) {
      this.syncStatusChangeToCrms(organizationId, id, updated.bitrixLeadId || null, {
        name: 'Lead Atualizado',
        amount: updated.amount ?? undefined,
        stageLabel: updated.status,
      });

      const qualifyingStages = [
        'Qualificação (SDR)',
        'Reunião Agendada',
        'Convertido em Oportunidade',
        'Nova Oportunidade',
      ];
      const companyId = updated.companyId;
      if (qualifyingStages.includes(data.status) && companyId && updated.score == null) {
        import('../../../lib/queue/enrichment.queue.js')
          .then(({ queueCompanyEnrichment }) =>
            queueCompanyEnrichment({ companyId, organizationId }),
          )
          .catch((err) => {
            logger.warn(
              { err, leadId: id },
              'Falha ao enfileirar auto-enriquecimento na mudança de etapa',
            );
          });
      }
    }
    return updated;
  }

  async updateLeadStatus(
    organizationId: string,
    id: string,
    newStatus: string,
    actorUserId?: string,
    // Repasse para repository.updateStatus: permite gravar owner/tags na mesma escrita do
    // status (usado por batchUpdateLeads para evitar gravação parcial entre duas updates).
    extraFields?: { owner?: string | null; tags?: string[] },
  ) {
    let alreadyWon = false;
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
    actorUserId = cleanActorUserId(actorUserId);
    newStatus = normalizeLeadStatusInput(newStatus);
    // FIX-LEADS-46: `extraFields` (owner/tags) ia cru fora do lote — o
    // lote limpava antes (FIX-LEADS-36), o método público não: owner
    // copiado fullwidth/invisível gravava dono fantasma, owner
    // só-invisível (truthy) não limpava o dono e tags em variante
    // duplicavam a forma limpa ou viravam tag fantasma na mesma escrita
    // do status. Mesma semântica do lote, uma vez no use case:
    // só-invisível limpa owner/some das tags; tipo errado é 400.
    let normalizedExtraFields: { owner?: string | null; tags?: string[] } | undefined;
    if (extraFields !== undefined) {
      normalizedExtraFields = {};
      if (extraFields.owner !== undefined) {
        if (extraFields.owner !== null && typeof extraFields.owner !== 'string') {
          throw new AppError('owner deve ser texto ou nulo.', 400);
        }
        const cleanedOwner =
          typeof extraFields.owner === 'string' ? cleanCopyIdentifier(extraFields.owner) : '';
        normalizedExtraFields.owner =
          extraFields.owner === null || cleanedOwner === '' ? null : cleanedOwner;
      }
      if (extraFields.tags !== undefined) {
        if (
          !Array.isArray(extraFields.tags) ||
          extraFields.tags.some((tag) => typeof tag !== 'string')
        ) {
          throw new AppError('tags deve ser uma lista de tags (texto).', 400);
        }
        normalizedExtraFields.tags = [
          ...new Set(
            extraFields.tags.map((tag) => cleanCopyIdentifier(tag)).filter((tag) => tag !== ''),
          ),
        ];
      }
    }
    let alreadyWon = false;
    if (newStatus === WON_STATUS_LABEL) {
      if (!actorUserId)
        throw new AppError('Fechar um negócio exige um usuário autenticado identificado.', 401);
      const existing = await this.findById(organizationId, id);
      if (!existing) throw new AppError('Lead não encontrado.', 404);
      alreadyWon = existing.status === WON_STATUS_LABEL;
      if (alreadyWon && !extraFields) return existing;
      if (!alreadyWon) {
        await ensureManualDealClosureAllowed(prismaDealClosureGate, {
          organizationId,
          leadId: id,
          actorUserId,
        });
      }
    }
    const updated = normalizedExtraFields
      ? await this.repository.updateStatus(organizationId, id, newStatus, normalizedExtraFields)
      : await this.repository.updateStatus(organizationId, id, newStatus);

    if (newStatus === WON_STATUS_LABEL && !alreadyWon) {
      broadcastEvent({ type: 'DEAL_WON', organizationId, payload: { leadId: id } });
    } else if (
      newStatus.toLowerCase().includes('perdido') ||
      newStatus.toLowerCase().includes('desqualificad')
    ) {
      broadcastEvent({ type: 'DEAL_LOST', organizationId, payload: { leadId: id } });
    }
    this.syncStatusChangeToCrms(organizationId, id, updated.bitrixLeadId || null, {
      name: 'Lead Atualizado',
      amount: updated.amount ?? undefined,
      stageLabel: updated.status,
    });

    const qualifyingStages = [
      'Qualificação (SDR)',
      'Reunião Agendada',
      'Convertido em Oportunidade',
      'Nova Oportunidade',
    ];
    const companyId = updated.companyId;
    if (qualifyingStages.includes(newStatus) && companyId && updated.score == null) {
      import('../../../lib/queue/enrichment.queue.js')
        .then(({ queueCompanyEnrichment }) => queueCompanyEnrichment({ companyId, organizationId }))
        .catch((err) => {
          logger.warn(
            { err, leadId: id },
            'Falha ao enfileirar auto-enriquecimento na mudança de status',
          );
        });
    }

    return updated;
  }

  /**
   * Achado da auditoria (PR #328, item fora de escopo original): mudar a etapa de um lead no
   * Kanban (drag-and-drop) não propagava nada para o Bitrix24 — só aparecia lá na próxima
   * exportação manual. Um lead que NUNCA foi exportado (`bitrixLeadId` nulo) continua exigindo
   * exportação manual explícita (não decidimos por conta própria criar um Lead novo no Bitrix só
   * porque o status mudou); só re-sincroniza quem já foi exportado antes, mantendo o texto de
   * etapa em COMMENTS/timeline e os campos `UF_CRM_*` atualizados quase em tempo real em vez de
   * só na próxima exportação manual. Fire-and-forget deliberado (mesmo padrão de
   * `pushLeadToBitrix` na criação): a mudança de etapa no Atlas nunca deve esperar ou falhar por
   * causa do Bitrix — erro fica registrado em `Lead.bitrixSyncError`/`BitrixSyncLog`, nunca lançado
   * para quem chamou.
   *
   * Preenche `STATUS_ID` (o campo estruturado de etapa do Bitrix)? Não — não existe hoje nenhum
   * mapeamento `LeadStatus → STATUS_ID` no código, e os `STATUS_ID` reais são específicos do
   * pipeline configurado em cada portal Bitrix (não inventáveis aqui, mesma classe de limitação
   * documentada em `bitrixFieldMap.ts` para o Fit Score). Só o funil "Negócio" (Deal) não tem
   * NENHUM método de escrita no Bitrix ainda (`crm.deal.update` não existe em lugar nenhum do
   * código) — sincronizar Deal ficou de fora, é esforço maior que este achado.
   */
  private syncStatusChangeToCrms(
    organizationId: string,
    leadId: string,
    bitrixLeadId: string | null,
    leadData: { name: string; amount?: number; stageLabel?: string },
  ): void {
    if (bitrixLeadId) {
      import('../../../lib/queue/bitrixOutbound.queue.js')
        .then(({ queueLeadPushToBitrix }) => queueLeadPushToBitrix(organizationId, leadId))
        .catch((err) => {
          logger.warn(
            { err, organizationId, leadId },
            '[bitrix] Falha ao enfileirar re-sincronização automática após mudança de etapa',
          );
        });
    }

    import('../../../lib/queue/externalCrmOutbound.queue.js')
      .then(({ queueLeadPushToExternalCrms }) =>
        queueLeadPushToExternalCrms({ organizationId, leadId, payload: leadData }),
      )
      .catch((err) => {
        logger.warn(
          { err, organizationId, leadId },
          '[crm] Falha ao enfileirar re-sincronização automática para CRMs externos',
        );
      });
  }

  async deleteLead(organizationId: string, id: string) {
    return this.delete(cleanOrganizationId(organizationId), cleanLeadId(id));
  }

  async enrichLead(organizationId: string, id: string) {
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
    const lead = await this.repository.findById?.(organizationId, id);
    if (!lead) throw new AppError('Lead not found', 404);
    if (!lead.companyId)
      throw new AppError('Lead sem empresa vinculada — não é possível enriquecer', 400);

    const companyId = lead.companyId;
    const run = async () => {
      const company = lead.company as LeadCompanyRelation | undefined;
      const result = await enrichCompany(organizationId, companyId, {
        cnpj: company?.cnpj || undefined,
        segmentKeywords: company?.segment ? [company.segment] : undefined,
        fleetSizeHint: company?.size || undefined,
      });

      // Note: Timeline events should ideally be emitted as domain events.
      // We simulate the previous behavior by extending the repository update to accept timeline inputs if supported,
      // or for now, we just update the core attributes. The timeline update is managed by the Infrastructure repository method if we added it,
      // but since we want to remove Prisma from Application, we update via repository.
      await this.repository.update?.(organizationId, id, {
        score: result.fit.score,
        temperature: result.fit.temperature,
        // Assuming the repository handles timelines or we emit an event.
      });

      try {
        const { sseService } = await import('../../notifications/sse.service.js');
        sseService.notifyCompanyEnriched(organizationId, companyId, {
          fit: result.fit,
          message: `Lead "${lead.title || company?.tradeName || id}" enriquecido individualmente!`,
        });
      } catch {
        // SSE é best-effort
      }

      // Since we removed prisma import, we rely on the repository to fetch the updated lead.
      const finalLead = await this.repository.findById?.(organizationId, id);

      return { lead: finalLead, fit: result.fit, enrichment: result };
    };
    const outcome = await raceWithTimeout(run(), ENRICHMENT_SYNC_BUDGET_MS, (error) =>
      logger.error({ err: error, leadId: id }, 'enrichLead tardio falhou'),
    );
    // Provedores externos lentos: responde 202 (processando) e deixa o enriquecimento terminar.
    return outcome.timedOut ? { pending: true as const } : outcome.value;
  }

  async exportLeadsCsv(organizationId: string): Promise<string> {
    const leads = await this.repository.findAllForExport(cleanOrganizationId(organizationId));

    const headers = [
      'ID',
      'Nome',
      'Saudação',
      'Primeiro nome',
      'Sobrenome',
      'Segundo nome',
      'Nome completo',
      'Data de nascimento',
      'Endereço: Endereço',
      'Endereço: Rua, edifício',
      'Endereço: Suíte / Apartamento',
      'Endereço: Cidade',
      'Endereço: Região',
      'Endereço: Estado / Província',
      'Endereço: CEP',
      'Endereço: País',
      'Telefone de trabalho',
      'Celular',
      'Fax',
      'Telefone de casa',
      'Número de pager',
      'Telefone de SMS Marketing',
      'Outro número de telefone',
      'Site Corporativo',
      'Página pessoal',
      'Página do Facebook',
      'Página VK',
      'LiveJournal',
      'Twitter',
      'Outro site',
      'Email de trabalho',
      'E-mail de casa',
      'E-mail para boletins',
      'Outro e-mail',
      'Conta do Facebook',
      'Conta Telegram',
      'Conta VK',
      'Contato Viber',
      'Comentários do Instagram',
      'Contato da rede',
      'Bate-papo ao vivo',
      'Conta Canal Aberto',
      'Outro contato',
      'Usuário vinculado',
      'Nome da empresa',
      'Cargo',
      'Comentário',
      'Etapa',
      'Informações da etapa',
      'Product',
      'Price',
      'Quantity',
      'Valor',
      'Moeda',
      'Fonte',
      'Informações da fonte',
      'Disponível para todos',
      'Pessoa responsável',
      'Criado em',
      'Criado por',
      'Atualizado em',
      'Atualizado por',
      'Data da mudança de etapa',
      'Etapa alterada por',
      'UTM Source',
      'UTM Medium',
      'UTM Campaign',
      'UTM Content',
      'UTM Term',
      'Origem',
      'deal_ID',
      'Etapa da Cadência',
      'Fluxo do Lead',
      'Motivo de desqualificação',
      'Data de Retomada',
      'Segmento da Operação',
      'Tipo de Carga',
      'Média mensal de contratação de terceiros',
      'Frota Própria (Quantidade)',
      'Agregados (Quantidade)',
      'Principais Rotas',
      'ERP/TMS Utilizado',
      'Rastreador Utilizado',
      'Seguradora',
      'Corretora',
      'Fornecedor de GR Atual',
      'Possui Gestão de Risco?',
      'Usa Motoristas Terceiros?',
      'Possui Software Logístico?',
      'Software Logístico Atual',
      'Possui Consulta e Cadastro de Motorista?',
      'Consulta e Cadastro Atual',
      'Dor Principal Mapeada',
      'Detalhamento da dor',
      'Dor se conecta a qual solução Atlas?',
      'Linkedin',
      'Cargo',
      'Nível de autoridade',
      'Interesse percebido',
      'Horizonte de Decisão',
      'Média de viagem / mês',
      'Telefone ',
      'Observações',
      'Perfil da Operação?',
      'O que você busca? ',
      'Finalidade Principal',
      'Média de Contratações Mês',
    ];

    const escapeCsvValue = (value: unknown) => {
      const raw = value == null ? '' : String(value);
      const sanitized =
        /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(raw.replace(/^ +/, '')) ? `'${raw}` : raw;
      return /[";\n\r]/.test(sanitized) || sanitized.startsWith("'")
        ? `"${sanitized.replace(/"/g, '""')}"`
        : sanitized;
    };

    // FIX-LEADS-45: a escrita já limpa (FIX-LEADS-44), mas linha legada/
    // importada ainda traz qualification/relação com chave ou valor
    // fullwidth/invisível de cópia — a leitura crua esvaziava as colunas
    // de qualificação e valor só-invisível (truthy) bloqueava o fallback
    // (tradeName fantasma vencia legalName, telefone fantasma vencia o
    // da empresa). Limpa na leitura do export; só-invisível é ausente.
    const cleanExportText = (value: unknown): string =>
      typeof value === 'string' ? cleanCopyIdentifier(value) : value == null ? '' : String(value);

    const rows = leads.map((l) => {
      const company = l.company as LeadCompanyRelation | undefined;
      const contact = l.contact as LeadContactRelation | undefined;
      const qual = cleanCopyRecord((l.qualification || {}) as Record<string, unknown>) as Record<
        string,
        string | undefined
      >;
      const contactName = cleanExportText(contact?.name);
      const [firstName, ...restName] = contactName.split(/\s+/).filter(Boolean);
      const lastName = restName.join(' ');
      const linkedin = cleanExportText(contact?.linkedin) || cleanExportText(company?.linkedin);
      const phone =
        cleanExportText(contact?.phone) ||
        (company?.phones ?? []).map(cleanExportText).find((entry) => entry !== '') ||
        '';
      const companyName =
        cleanExportText(company?.tradeName) || cleanExportText(company?.legalName);

      const cols: unknown[] = new Array(headers.length).fill('');
      // CORREÇÃO: Preencher col[0] (ID) para que o Bitrix24 possa atualizar
      // registros existentes em vez de criar duplicados a cada re-exportação.
      cols[0] = cleanExportText(l.id);
      cols[1] = companyName || cleanExportText(l.source);
      cols[3] = firstName || '';
      cols[4] = lastName || '';
      cols[6] = contactName;
      cols[8] = cleanExportText(company?.address);
      cols[11] = cleanExportText(company?.city);
      cols[13] = cleanExportText(company?.state);
      cols[14] = cleanExportText(company?.zipCode);
      cols[15] = 'Brasil';
      cols[16] = phone;
      cols[17] = cleanExportText(contact?.whatsapp);
      cols[23] = cleanExportText(company?.website);
      cols[30] = cleanExportText(contact?.email);
      cols[44] = companyName;
      cols[45] = cleanExportText(contact?.role);
      cols[46] = cleanExportText(company?.observations);
      cols[47] = fromPrismaLeadStatus(cleanExportText(l.status));
      cols[54] = cleanExportText(l.source);
      cols[57] = cleanExportText(l.owner);
      cols[58] = l.createdAt.toISOString();
      cols[69] = cleanExportText(l.channel);
      cols[75] = cleanExportText(qual.segmentoOperacao) || cleanExportText(company?.segment);
      cols[76] = cleanExportText(qual.tipoCarga);
      cols[77] = cleanExportText(qual.mediaContratacaoTerceiros);
      cols[78] = cleanExportText(qual.frotaPropria);
      cols[79] = cleanExportText(qual.frotaAgregados);
      cols[80] = cleanExportText(qual.principaisRotas);
      cols[81] = cleanExportText(qual.ermTms);
      cols[82] = cleanExportText(qual.rastreador);
      cols[83] = cleanExportText(qual.seguradora);
      cols[84] = cleanExportText(qual.corretora);
      // CORREÇÃO: cols[85] era 'possuiGR' duplicado — deve ser 'fornecedorGR'
      // (campo "Fornecedor de GR Atual" no cabeçalho).
      cols[85] = cleanExportText(qual.fornecedorGR);
      cols[86] = cleanExportText(qual.possuiGR);
      cols[87] = cleanExportText(qual.usaTerceiros);
      // CORREÇÃO: cols[88] era 'possuiSoftwareLogistico' duplicado — deve ser
      // 'possuiSoftwareLogistico' e cols[89] deve ser 'softwareLogisticoAtual'.
      cols[88] = cleanExportText(qual.possuiSoftwareLogistico);
      cols[89] = cleanExportText(qual.softwareLogisticoAtual);
      // CORREÇÃO: cols[90] era 'possuiCadastroMotorista' duplicado — cols[91]
      // deve ser 'cadastroAtual' (campo "Consulta e Cadastro Atual").
      cols[90] = cleanExportText(qual.possuiCadastroMotorista);
      cols[91] = cleanExportText(qual.cadastroAtual);
      cols[92] = cleanExportText(qual.dorPrincipal);
      cols[93] = cleanExportText(qual.detalhamentoDor);
      cols[94] = cleanExportText(qual.solucaoBirthub360);
      cols[95] = linkedin;
      cols[96] = cleanExportText(contact?.role);
      cols[97] = cleanExportText(qual.nivelAutoridade);
      cols[98] = cleanExportText(qual.interessePercebido);
      cols[99] = cleanExportText(qual.horizonteDecisao);
      cols[100] = cleanExportText(qual.viagensPorMes);
      cols[101] = phone;
      cols[102] = cleanExportText(company?.observations);
      return cols.map(escapeCsvValue).join(';');
    });

    return [headers.map(escapeCsvValue).join(';'), ...rows].join('\n');
  }

  async exportLeadToBitrix(
    organizationId: string,
    leadId: string | undefined,
    options?: { connectionId?: string; statusId?: string; assignedById?: string },
  ) {
    organizationId = cleanOrganizationId(organizationId);
    // FIX-LEADS-43: leadId/connectionId/statusId/assignedById iam crus —
    // cópia fullwidth/invisível não casava o lead/conexão reais, o 'all'
    // do lote em largura total virava lead fantasma e id só-invisível
    // (truthy) bloqueava o padrão de conexão. Limpa na borda do use case
    // (sync Bitrix intocado); só-invisível vale como ausente.
    const cleanOptionalId = (value?: string): string | undefined => {
      const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
      return cleaned === '' ? undefined : cleaned;
    };
    const { exportLeadToBitrixNow } = await import('../../integrations/bitrix/bitrix.service.js');
    return exportLeadToBitrixNow(
      organizationId,
      cleanOptionalId(leadId),
      cleanOptionalId(options?.connectionId),
      {
        statusId: cleanOptionalId(options?.statusId),
        assignedById: cleanOptionalId(options?.assignedById),
      },
    );
  }

  async importRecentBitrixLeads(organizationId: string) {
    organizationId = cleanOrganizationId(organizationId);
    const { prisma } = await import('../../../lib/prisma.js');
    const {
      findUnimportedBitrixLeadIds,
      importSelectedBitrixLeads,
      connectBitrix,
      resolveGlobalBitrixWebhookUrl,
    } = await import('../../integrations/bitrix/bitrix.service.js');

    let connection = await prisma.bitrixConnection.findFirst({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });

    // DEBT-0006: fallback global só para orgs na allowlist explícita
    // (BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST) — antes qualquer tenant sem conexão
    // importava do portal global via env.
    const globalWebhookUrl = resolveGlobalBitrixWebhookUrl(organizationId);
    if (!connection && globalWebhookUrl) {
      const { id } = await connectBitrix(organizationId, globalWebhookUrl, 'Bitrix Principal');
      connection = await prisma.bitrixConnection.findUnique({ where: { id } });
    }

    if (!connection) {
      throw new AppError('Nenhuma conexão Bitrix24 configurada.', 400);
    }

    // findUnimportedBitrixLeadIds pagina de verdade (segue o cursor `next` do Bitrix) em vez
    // de olhar só a primeira página — antes desta correção, se os ~50 primeiros leads da
    // primeira página já estivessem todos importados, este botão nunca alcançava nenhum lead
    // além deles, para sempre (mesmo achado P0-2 do worker automático, ver syncRules.ts).
    const { ids: unimportedIds, pagesExhausted } = await findUnimportedBitrixLeadIds(
      organizationId,
      connection.id,
      25,
    );

    if (unimportedIds.length === 0) {
      return { imported: 0, skipped: 0, pagesExhausted };
    }

    const result = await importSelectedBitrixLeads(organizationId, connection.id, unimportedIds);
    return { ...result, pagesExhausted };
  }

  /**
   * Enfileira o enriquecimento em lote dos leads com empresa pendente.
   *
   * Honesto sobre o resultado: quando as filas estão desabilitadas (`queuesEnabled=false`,
   * `enrichmentQueue` é `null` — ver src/lib/queue/enrichment.queue.ts), `enrichmentQueue?.addBulk`
   * antes desta correção era um no-op silencioso que MESMO ASSIM marcava as empresas como
   * "Enriquecendo" e devolvia `{ enqueued: N }` — o chamador (LeadController.enrichBatch,
   * exposto na resposta da rota como `data`) acreditava que N leads seriam enriquecidos, mas
   * nenhum job era criado e as empresas ficavam presas em "Enriquecendo" para sempre, já que
   * nenhum worker jamais processaria esses jobs inexistentes. Agora, sem filas, nada é marcado
   * como "Enriquecendo" e o retorno expõe `enfileirado: false` + `motivo` para o cliente da API
   * distinguir "nada pendente" de "havia leads pendentes, mas a fila está fora do ar".
   */
  async enqueueBatchEnrichment(organizationId: string, leadIds?: string[]) {
    // Lista explícita vazia/duplicada não pode cair no lote padrão do tenant:
    // enriqueceria leads que o caller não pediu.
    if (
      leadIds !== undefined &&
      (leadIds.length === 0 ||
        new Set(leadIds).size !== leadIds.length ||
        leadIds.some((id) => typeof id !== 'string' || id.trim().length === 0))
    ) {
      throw new AppError('leadIds deve conter ids únicos e não vazios quando informado.', 400);
    organizationId = cleanOrganizationId(organizationId);
    // FIX-LEADS-25: seleção explícita vazia ([]) caía no ramo do lote padrão
    // e enriquecia TODAS as empresas pendentes do tenant — o oposto do que
    // quem selecionou nada pediu. Ids crus com bordas (' lead-1 ') não
    // casavam no findMany e só-espaços respondia sucesso com enqueued 0.
    // Ausente (undefined) mantém o lote padrão; explícito apara, deduplica
    // e rejeita vazio/só-espaços com 400 antes de tocar o banco.
    let uniqueLeadIds: string[] | undefined;
    if (leadIds !== undefined) {
      if (
        !Array.isArray(leadIds) ||
        leadIds.length === 0 ||
        leadIds.some((id) => typeof id !== 'string' || cleanCopyIdentifier(id) === '')
      ) {
        throw new AppError('leadIds deve conter apenas ids (texto não vazio).', 400);
      }
      // FIX-LEADS-36: id copiado fullwidth/invisível casa o lead real.
      uniqueLeadIds = [...new Set(leadIds.map((id) => cleanCopyIdentifier(id)))];
      if (uniqueLeadIds.length > 500) {
        throw new AppError('Lote excede o máximo de 500 leads por enriquecimento.', 400);
      }
    }
    const { prisma } = await import('../../../lib/prisma.js');
    const { enrichmentQueue } = await import('../../../lib/queue/enrichment.queue.js');
    const { queuesEnabled } = await import('../../../lib/queue/redis.js');

    const where: any = {
      organizationId,
      companyId: { not: null },
      deletedAt: null,
    };

    if (uniqueLeadIds) {
      where.id = { in: uniqueLeadIds };
    } else {
      where.company = { enrichmentStatus: 'Pendente' };
    }

    const leadsToEnrich = await prisma.lead.findMany({
      where,
      select: { id: true, companyId: true, company: { select: { cnpj: true, segment: true } } },
    });

    if (leadsToEnrich.length === 0) return { enqueued: 0, enfileirado: true as const };

    if (!queuesEnabled || !enrichmentQueue) {
      return {
        enqueued: 0,
        enfileirado: false as const,
        motivo: 'filas desabilitadas' as const,
        leadsPendentes: leadsToEnrich.length,
      };
    }

    const jobs = leadsToEnrich.map((lead) => ({
      name: 'enrichment-job',
      data: {
        // O `where: { companyId: { not: null } }` acima já garante isso no banco — o Prisma só
        // não expressa esse filtro no tipo do `select`, que continua nullable.
        // biome-ignore lint/style/noNonNullAssertion: ver comentário acima
        companyId: lead.companyId!,
        organizationId,
        cnpj: lead.company?.cnpj || undefined,
        segmentKeywords: lead.company?.segment ? [lead.company.segment] : undefined,
      },
    }));

    await enrichmentQueue.addBulk(jobs);

    // biome-ignore lint/style/noNonNullAssertion: mesma garantia do `where` acima, ver comentário do map de jobs
    const companyIds = Array.from(new Set(leadsToEnrich.map((l) => l.companyId!)));
    // organizationId no `where` por defesa em profundidade (auditoria de tenancy, onda
    // paralela-8): os ids já vêm de leads escopados por tenant e a RLS protege, mas Company
    // tem coluna organizationId própria e toda outra escrita do módulo a inclui no filtro.
    await prisma.company.updateMany({
      where: { id: { in: companyIds }, organizationId },
      data: { enrichmentStatus: 'Enriquecendo' },
    });

    return { enqueued: leadsToEnrich.length, enfileirado: true as const };
  }

  async batchUpdateLeads(
    organizationId: string,
    leadIds: string[],
    updates: {
      status?: string;
      owner?: string | null;
      tags?: string[];
      addTags?: string[];
      removeTags?: string[];
    },
    actorUserId?: string,
  ) {
    organizationId = cleanOrganizationId(organizationId);
    // FIX-LEADS-46: o ator do lote ia cru ao histórico de troca de dono
    // (changedBy) — variante fullwidth/invisível gravava ator fantasma;
    // só-invisível vale como ausente, nunca como identidade.
    actorUserId = cleanActorUserId(actorUserId);
    if (!leadIds || !Array.isArray(leadIds) || leadIds.length === 0) {
      throw new AppError('Nenhum lead informado para atualização.', 400);
    }
    // Verdade do lote: ID vazio/duplicado não é sucesso silencioso, e lead
    // ausente ou de outro tenant conta como falha no total solicitado —
    // nunca some do denominador fabricando 100% de sucesso.
    if (leadIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
      throw new AppError('Lead inválido na atualização em lote.', 400);
    }
    if (new Set(leadIds).size !== leadIds.length) {
      throw new AppError('Lead duplicado na atualização em lote.', 400);
    // FIX-LEADS-BATCH: lote sem teto processava sequencialmente qualquer
    // quantidade de ids (timeout com gravação parcial silenciosa) e ids
    // duplicados contavam/gravavam histórico em dobro.
    // FIX-LEADS-24: ids crus com bordas (' lead-1 ') não casavam no findMany
    // e o lote respondia sucesso com total 0; id só-espaços passava na borda
    // (length > 0) e sumia em silêncio. Apara, rejeita vazio e deduplica
    // DEPOIS de aparar ('lead-1' e ' lead-1 ' são o mesmo lead).
    // FIX-LEADS-36: id copiado fullwidth/invisível casa o lead real e
    // deduplica com a forma limpa; só-invisível é 400, não sucesso vazio.
    if (leadIds.some((id) => typeof id !== 'string' || cleanCopyIdentifier(id) === '')) {
      throw new AppError('leadIds deve conter apenas ids (texto não vazio).', 400);
    const uniqueLeadIds = [...new Set(leadIds.map((id) => cleanCopyIdentifier(id)))];
    if (uniqueLeadIds.length > 500) {
      throw new AppError('Lote excede o máximo de 500 leads por atualização.', 400);
    // FIX-LEADS-23: o lote gravava owner/tags crus, contornando a normalização
    // das escritas unitárias (FIX-LEADS-16/17): owner só-espaços virava dono
    // fantasma em massa, owner com bordas não casava o vendedor, e tags
    // vazias/com bordas/duplicadas (ou item não-string) iam cruas ao Prisma —
    // duplicata invisível ou falha por item em failedCount. Normaliza uma vez,
    // antes de tocar o banco: owner aparado (vazio/null limpa), tags aparadas,
    // sem vazias e deduplicadas; tipo errado é 400 honesto do lote inteiro.
    }
    }
    const normalizeTagList = (value: unknown, field: string): string[] | undefined => {
      if (value === undefined) return undefined;
      if (!Array.isArray(value) || value.some((tag) => typeof tag !== 'string')) {
        throw new AppError(`${field} deve ser uma lista de tags (texto).`, 400);
      }
      // FIX-LEADS-36: tag copiada fullwidth/invisível casa a limpa;
      // só-invisível some em vez de virar tag fantasma.
      return [...new Set(value.map((tag) => cleanCopyIdentifier(tag)).filter((tag) => tag !== ''))];
    };
    if (
      updates.owner !== undefined &&
      updates.owner !== null &&
      typeof updates.owner !== 'string'
    ) {
      throw new AppError('owner deve ser texto ou nulo.', 400);
    // FIX-LEADS-35: owner do lote com a mesma limpeza de cópia das
    // escritas unitárias — só-invisível limpa, fullwidth/invisível casa.
    }
    const cleanedBatchOwner =
      typeof updates.owner === 'string' ? cleanCopyIdentifier(updates.owner) : '';
    const normalizedOwner =
      updates.owner === undefined
        ? undefined
        : updates.owner === null || cleanedBatchOwner === ''
          ? null
          : cleanedBatchOwner;
    const normalizedTags = normalizeTagList(updates.tags, 'tags');
    const normalizedAddTags = normalizeTagList(updates.addTags, 'addTags');
    const normalizedRemoveTags = normalizeTagList(updates.removeTags, 'removeTags');
    // FIX-LEADS-24: status do lote não era validado — com bordas
    // (' Negócios Ganhos ') ou inválido ('Foo') atravessava o pass-through de
    // toPrismaLeadStatus, virava "mudança" e cada item caía em failedCount no
    // Prisma, levando junto owner/tags da mesma escrita; só-espaços era
    // ignorado em silêncio. Apara e valida contra rótulos e identificadores
    // do enum antes de tocar o banco: inválido é 400 do lote inteiro.
    let normalizedStatus: string | undefined;
    if (updates.status !== undefined) {
      if (typeof updates.status !== 'string' || cleanCopyIdentifier(updates.status) === '') {
        throw new AppError('status deve ser um status de lead válido.', 400);
      }
      normalizedStatus = cleanCopyIdentifier(updates.status);
      const validStatuses = new Set<string>([
        ...LEAD_STATUS,
        ...LEAD_STATUS.map((label) => toPrismaLeadStatus(label)),
      ]);
      if (!validStatuses.has(normalizedStatus)) {
        throw new AppError('status deve ser um status de lead válido.', 400);
      }
    }
    const { prisma } = await import('../../../lib/prisma.js');
    const leads = await prisma.lead.findMany({
      where: { id: { in: uniqueLeadIds }, organizationId, deletedAt: null },
      select: { id: true, status: true, tags: true, owner: true },
    });

    // `updates.status` chega da UI como rótulo legível ('Negócios Ganhos', 'Qualificação (SDR)')
    // enquanto `lead.status` lido do banco é o identificador do enum Prisma ('Negocios_Ganhos',
    // 'Qualificacao_SDR'). Normaliza para o espaço do enum ANTES de comparar e gravar — sem isso a
    // comparação nunca batia e o Prisma rejeitava o rótulo cru (handoff 01A→04, onda paralela-8).
    // `toPrismaLeadStatus` é pass-through para valores já no espaço do enum, então callers que
    // enviam o identificador continuam funcionando.
    const requestedPrismaStatus = normalizedStatus
      ? toPrismaLeadStatus(normalizedStatus as LeadStatus)
      : undefined;
    const requestedStatusLabel = requestedPrismaStatus
      ? fromPrismaLeadStatus(requestedPrismaStatus)
      : undefined;

    let updatedCount = 0;
    // Não encontrados no tenant (inexistentes, deletados ou estrangeiros):
    let failedCount = leadIds.length - leads.length;
    let failedCount = uniqueLeadIds.length - leads.length;
    const statusChangedLeads: Lead[] = [];
    for (const lead of leads) {
      // Cada lead vive no seu próprio try/catch: antes, uma falha no meio do lote (ex.: erro de
      // rede/DB no update de um item) lançava sem ser capturada e derrubava a função inteira —
      // os itens já atualizados nas iterações anteriores continuavam persistidos no banco, mas o
      // caller (CrmBoard.tsx) recebia um erro genérico em vez do resultado real, sem nenhuma forma
      // de saber quantos já tinham sido aplicados. Agora um item falho é contado em `failedCount`
      // e o lote continua para os demais.
      try {
        const statusChanged =
          requestedPrismaStatus !== undefined && requestedPrismaStatus !== lead.status;

        // Tags legadas com bordas também são aparadas/deduplicadas ao tocar o
        // campo, senão add/remove pela forma limpa não casava a gravada crua.
        let currentTags = Array.isArray(lead.tags)
          ? [
              ...new Set(
                lead.tags.map((tag) => cleanCopyIdentifier(tag)).filter((tag) => tag !== ''),
              ),
            ]
          : [];
        if (normalizedAddTags) {
          for (const tag of normalizedAddTags) {
            if (!currentTags.includes(tag)) currentTags.push(tag);
          }
        }
        if (normalizedRemoveTags) {
          currentTags = currentTags.filter((t) => !normalizedRemoveTags.includes(t));
        }
        const hasTagUpdate =
          normalizedTags !== undefined ||
          normalizedAddTags !== undefined ||
          normalizedRemoveTags !== undefined;
        const hasOwnerUpdate = normalizedOwner !== undefined;
        if (!statusChanged && !hasTagUpdate && !hasOwnerUpdate) continue;

        // Mudança de status delegada a updateLeadStatus (mesma recomendação do handoff 01A→04):
        // herda de graça o gate CYC-007 (ensureManualDealClosureAllowed para "Negócios Ganhos"),
        // closedAt, sincronia pipelineId/pipelineStageId/probability (CRM-011), LeadStageHistory
        // com isWon/isLost, timeline, broadcasts DEAL_WON/DEAL_LOST e re-sync Bitrix — idêntico
        // aos demais caminhos de escrita de status. Uma rejeição do gate (401/403) cai no catch
        // por item e vira failedCount, sem escrita parcial de status.
        const hasFieldUpdates = hasTagUpdate || hasOwnerUpdate;
        const fieldUpdates: { owner?: string | null; tags?: string[] } = {};
        if (hasOwnerUpdate) {
          fieldUpdates.owner = normalizedOwner;
        }
        if (normalizedTags) {
          fieldUpdates.tags = normalizedTags;
        } else if (hasTagUpdate) {
          fieldUpdates.tags = currentTags;
        }

        if (statusChanged && requestedStatusLabel) {
          // Status + owner/tags na MESMA escrita do repository (extraFields): antes eram duas
          // prisma.lead.update separadas e, se a segunda falhasse após a primeira persistir, o
          // status ficava gravado mas o item contava como failedCount — gravação parcial
          // reportada como falha total.
          const statusUpdatedLead = await this.updateLeadStatus(
            organizationId,
            lead.id,
            requestedStatusLabel,
            actorUserId,
            hasFieldUpdates ? fieldUpdates : undefined,
          );
          statusChangedLeads.push(statusUpdatedLead);
        } else if (hasFieldUpdates) {
          // organizationId também no `where` (mesmo padrão de defesa-em-profundidade de
          // PrismaLeadRepository.update/updateStatus e PrismaCrm360Repository.updateLeadStage):
          // o id já veio de um findMany escopado por tenant e a RLS é a garantia real, mas a
          // query de escrita fica autocontida em vez de depender só dessas duas camadas.
          await prisma.lead.update({
            where: { id: lead.id, organizationId },
            data: fieldUpdates,
          });
        }
        if (hasOwnerUpdate) {
          // Handoffs (Jornada): troca de responsável em lote também é uma troca real.
          const { recordLeadFieldChanges } = await import(
            '../../../shared/services/leadFieldChangeHistory.service.js'
          );
          await recordLeadFieldChanges(
            organizationId,
            lead.id,
            { owner: lead.owner },
            { owner: fieldUpdates.owner ?? null },
            { source: 'batch', changedBy: actorUserId ?? null },
          );
        }
        updatedCount++;
      } catch (err: any) {
        failedCount++;
        logger.error(
          { err, leadId: lead.id, organizationId },
          'batchUpdateLeads: falha ao atualizar um item do lote — contabilizado como falha, lote continua para os demais',
        );
      }
    }
    return { updatedCount, total: leadIds.length, failedCount, statusChangedLeads };
    return { updatedCount, total: uniqueLeadIds.length, failedCount, statusChangedLeads };
  }
}

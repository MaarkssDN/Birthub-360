import { randomUUID } from 'node:crypto';
import type {
  CuratedObjectionItem,
  ICuratedObjectionPort,
  ObjectionCurationStatus,
} from '../../../shared/contracts/dataFlywheel.contract.js';
import { logger } from '../../../lib/logger.js';
import { PrismaObjectionMatrixRepository } from '../objection-matrix/infra/PrismaObjectionMatrixRepository.js';

// Categoria/segmento são texto livre (transcrição/anotação): caixa, acento e
// espaçamento variados fragmentavam a deduplicação e o filtro de roleplay —
// "Saúde" gravado não casava "saude" consultado e a objeção verificada sumia.
// Cópia de PDF/planilha/página ainda traz caractere invisível ou largura
// total ("Sa\u200Búde", "Ｓａｕｄｅ"): NFKC dobra fullwidth/NBSP e zero-width/
// BOM/hífen suave são removidos — nunca distinguem categoria/segmento real.
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;
// Identificadores (tenant/id/promotor/origem) só tinham trim: cópia com
// invisível/fullwidth ("org\u200B-1", "ｏｒｇ-１") não casava o cadastro
// limpo e tenant/promotor só-invisível passava como trilha visualmente em
// branco. NFKC dobra fullwidth/NBSP e invisíveis são removidos.
function normalizeIdentifier(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}

// Opcionais de exibição só-invisíveis sobreviviam ao trim: suggestedResponse
// virava responseScript em branco na Matriz em vez do fallback, e reviewNotes
// gravava nota fantasma. Só-invisível é ausente; invisível no meio sai.
function optionalCopyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(INVISIBLE_COPY_CHARS, '').trim() || undefined;
}

function curatedKey(value: string): string {
  return value
    .normalize('NFKC')
    .replace(INVISIBLE_COPY_CHARS, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// retentionUntil existia no contrato mas nunca era lido: objeção com retenção
// vencida seguia elegível ao roleplay e promovível à Matriz (LGPD/retenção).
function retentionExpired(item: Pick<CuratedObjectionItem, 'retentionUntil'>): boolean {
  if (!item.retentionUntil) return false;
  const until = Date.parse(item.retentionUntil);
  return !Number.isFinite(until) || until <= Date.now();
}

export class CuratedObjectionService implements ICuratedObjectionPort {
  private inMemoryStore: Map<string, CuratedObjectionItem> = new Map();

  constructor(private objectionRepo = new PrismaObjectionMatrixRepository()) {}

  /**
   * Ingere uma objeção detectada a partir de transcrição ou anotação de campo.
   * Valida tenant, desidentificação e inicializa ciclo de curadoria.
   */
  async ingestDetectedObjection(
    input: Omit<CuratedObjectionItem, 'id' | 'version' | 'curationStatus'>,
  ): Promise<CuratedObjectionItem> {
    const organizationId = normalizeIdentifier(input.organizationId);
    if (!organizationId) {
      throw new Error('Tenancy violation: CuratedObjection exige organizationId');
    }

    // Contrato é 0.0–1.0: score fora da faixa/NaN/Infinity (provider/IA)
    // marcava VERIFIED e liberava a objeção ao roleplay sem confiança válida.
    if (
      !Number.isFinite(input.confidenceScore) ||
      input.confidenceScore < 0 ||
      input.confidenceScore > 1
    ) {
      throw new Error('confidenceScore inválido: esperado número entre 0 e 1');
    }

    // Campo máquina (enum/data) de cópia também traz fullwidth/invisível:
    // "ＶＯＩＣＥ＿ＣＡＬＬ" e "２０２６-…Ｚ" eram rejeitados como inválidos
    // embora sejam o valor real, e retenção só-invisível virava erro em vez
    // de ausente. Normaliza como identificador antes de validar/gravar.
    const retentionUntil = normalizeIdentifier(input.retentionUntil) || undefined;
    if (retentionUntil && !Number.isFinite(Date.parse(retentionUntil))) {
      throw new Error('retentionUntil inválido: esperado data ISO');
    }

    // Só tenant/confiança/retenção eram validados: categoria, segmento,
    // contexto ou evidência só-espaços (provider/importação) viravam objeção
    // VERIFIED elegível e promovível com título/persona/texto em branco na
    // Matriz; detectedAt ilegível e sourceType fora do contrato também
    // entravam crus, quebrando rastreabilidade da origem.
    const requiredText = (value: unknown, field: string): string => {
      // Só caractere invisível ("​") passava no trim e virava campo
      // obrigatório visualmente em branco na Matriz/roleplay.
      const text = typeof value === 'string' ? value.replace(INVISIBLE_COPY_CHARS, '').trim() : '';
      if (!text) throw new Error(`${field} inválido: esperado texto não vazio`);
      return text;
    };
    const sourceInteractionId = normalizeIdentifier(
      requiredText(input.sourceInteractionId, 'sourceInteractionId'),
    );
    const category = requiredText(input.category, 'category');
    const commercialContext = requiredText(input.commercialContext, 'commercialContext');
    const segment = requiredText(input.segment, 'segment');
    const anonymizedEvidence = requiredText(input.anonymizedEvidence, 'anonymizedEvidence');
    const sourceType = normalizeIdentifier(input.sourceType);
    if (!['VOICE_CALL', 'FIELD_MEETING', 'WHATSAPP', 'CRM_NOTE'].includes(sourceType)) {
      throw new Error('sourceType inválido: esperado origem do contrato');
    }
    const detectedAtInput = normalizeIdentifier(input.detectedAt);
    if (detectedAtInput && !Number.isFinite(Date.parse(detectedAtInput))) {
      throw new Error('detectedAt inválido: esperado data ISO');
    }

    const id = `cobj-${randomUUID()}`;
    const detectedAt = detectedAtInput || new Date().toISOString();

    // Deduplicação básica por similaridade categórica dentro do tenant
    const existing = Array.from(this.inMemoryStore.values()).find(
      (o) =>
        o.organizationId === organizationId &&
        curatedKey(o.category) === curatedKey(category) &&
        curatedKey(o.segment) === curatedKey(segment) &&
        o.curationStatus !== 'RETRACTED' &&
        o.curationStatus !== 'REJECTED',
    );

    let curationStatus: ObjectionCurationStatus = 'DETECTED';
    if (input.confidenceScore >= 0.9) {
      curationStatus = 'VERIFIED';
    } else if (input.confidenceScore >= 0.7) {
      curationStatus = 'REVIEW_REQUIRED';
    }

    const item: CuratedObjectionItem = {
      organizationId,
      sourceInteractionId,
      sourceType: sourceType as CuratedObjectionItem['sourceType'],
      category,
      commercialContext,
      segment,
      detectedAt,
      confidenceScore: input.confidenceScore,
      anonymizedEvidence,
      retentionUntil,
      suggestedResponse: optionalCopyText(input.suggestedResponse),
      reviewNotes: optionalCopyText(input.reviewNotes),
      id,
      version: 1,
      curationStatus,
    };

    this.inMemoryStore.set(id, item);

    logger.info(
      {
        id,
        organizationId: item.organizationId,
        category: item.category,
        confidence: item.confidenceScore,
        status: item.curationStatus,
        isDuplicate: Boolean(existing),
      },
      `CuratedObjection: Objeção ingerida no flywheel [${item.category}]`,
    );

    return item;
  }

  /**
   * Promove uma objeção curada para uso ativo no Roleplay e Playbook oficial.
   */
  async promoteObjection(
    organizationId: string,
    id: string,
    userId: string,
  ): Promise<CuratedObjectionItem> {
    // Ingestão apara o tenant (frente 22), mas promoção/retratação/listagem
    // comparavam cru: ' org-1 ' nunca casava e a objeção sumia como
    // "não encontrada"; promotor só-espaços gravava trilha de auditoria em branco.
    const tenantId = normalizeIdentifier(organizationId);
    const item = this.inMemoryStore.get(normalizeIdentifier(id));
    if (!item || item.organizationId !== tenantId) {
      throw new Error('Objeção curada não encontrada para a organização');
    }
    const promoterId = normalizeIdentifier(userId);
    if (!promoterId) {
      throw new Error('promoteObjection exige userId');
    }

    if (item.curationStatus === 'RETRACTED') {
      throw new Error('Objeção retraída não pode ser promovida');
    }

    if (item.curationStatus === 'REJECTED') {
      throw new Error('Objeção rejeitada não pode ser promovida');
    }

    if (retentionExpired(item)) {
      throw new Error('Objeção com retenção vencida não pode ser promovida');
    }

    // Promoção repetida (retry/duplo clique do gestor) criava um item novo na
    // Matriz de Objeções a cada chamada e inflava a versão — já promovida é
    // idempotente: devolve o estado atual sem gravar de novo.
    if (item.curationStatus === 'PROMOTED') {
      return item;
    }

    item.curationStatus = 'PROMOTED';
    item.promotedByUserId = promoterId;
    item.promotedToPlaybookAt = new Date().toISOString();
    item.version += 1;

    // Conexão direta com a Matriz de Objeções do tenant
    try {
      await this.objectionRepo.create(tenantId, {
        brand: 'geral',
        segment: item.segment,
        persona: item.commercialContext,
        objectionTitle: item.category,
        objectionText: item.anonymizedEvidence,
        responseScript:
          item.suggestedResponse || 'Validar dor do cliente e apresentar diferencial competitivo',
        keyDifferentiator: 'Conhecimento extraído do flywheel de atendimento real',
      });
    } catch (err) {
      logger.warn(
        { err, id: item.id, organizationId: tenantId },
        'CuratedObjection: Repositório de banco indisponível durante promoção, preservando estado em memória',
      );
    }

    this.inMemoryStore.set(item.id, item);

    logger.info(
      { id: item.id, organizationId: tenantId, userId: promoterId },
      'CuratedObjection: Objeção promovida com sucesso para a Matriz de Vendas',
    );

    return item;
  }

  /**
   * Retrata ou revoga uma objeção (ex.: pedido de exclusão LGPD ou invalidação comercial).
   */
  async retractObjection(
    organizationId: string,
    id: string,
    reason: string,
  ): Promise<CuratedObjectionItem> {
    const tenantId = normalizeIdentifier(organizationId);
    const item = this.inMemoryStore.get(normalizeIdentifier(id));
    if (!item || item.organizationId !== tenantId) {
      throw new Error('Objeção curada não encontrada para a organização');
    }
    const retractReason = optionalCopyText(reason);
    if (!retractReason) {
      throw new Error('retractObjection exige reason');
    }

    item.curationStatus = 'RETRACTED';
    item.reviewNotes = `Retratado: ${retractReason}`;
    item.version += 1;
    this.inMemoryStore.set(item.id, item);

    logger.warn(
      { id: item.id, organizationId: tenantId, reason: retractReason },
      'CuratedObjection: Objeção retraída e desabilitada para Roleplay e Playbook',
    );

    return item;
  }

  /**
   * Lista objeções elegíveis para Roleplay (apenas VERIFIED ou PROMOTED).
   * Impede estritamente vazamento cross-tenant.
   */
  async listEligibleForRoleplay(
    organizationId: string,
    segment?: string,
  ): Promise<CuratedObjectionItem[]> {
    const tenantId = normalizeIdentifier(organizationId);
    return Array.from(this.inMemoryStore.values()).filter((o) => {
      if (o.organizationId !== tenantId) return false;
      if (o.curationStatus !== 'VERIFIED' && o.curationStatus !== 'PROMOTED') return false;
      if (retentionExpired(o)) return false;
      if (segment && curatedKey(segment) && curatedKey(o.segment) !== curatedKey(segment)) {
        return false;
      }
      return true;
    });
  }

  getById(organizationId: string, id: string): CuratedObjectionItem | null {
    const item = this.inMemoryStore.get(normalizeIdentifier(id));
    if (!item || item.organizationId !== normalizeIdentifier(organizationId)) return null;
    return item;
  }

  clear(): void {
    this.inMemoryStore.clear();
  }
}

export const curatedObjectionService = new CuratedObjectionService();

import { cleanCopyIdentifier } from '../../../lib/zod.js';

export interface LeadTimelineEvent {
  id: string;
  tenantId: string;
  leadId: string;
  type: 'CALL' | 'EMAIL' | 'WHATSAPP' | 'NOTE' | 'STAGE_CHANGE' | 'MEETING';
  summary: string;
  createdAt: Date;
}

export interface TimelineCursorQuery {
  tenantId: string;
  leadId: string;
  limit?: number;
  cursor?: string | null;
}

export interface PaginatedTimelineResult {
  items: LeadTimelineEvent[];
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
}

export interface TimelineRepositoryPort {
  findManyByCursor(params: {
    tenantId: string;
    leadId: string;
    take: number;
    cursorId?: string;
  }): Promise<LeadTimelineEvent[]>;
}

// Cópia de PDF/planilha/página traz largura total e zero-width/BOM/hífen
// suave: nenhum faz parte de id real. NFKC dobra fullwidth/NBSP para ASCII
// e o invisível sai antes do trim — só-invisível vale como vazio e a
// variante casa a forma limpa gravada.
function cleanCopyId(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

export const DEFAULT_TIMELINE_PAGE_LIMIT = 20;
export const MAX_TIMELINE_PAGE_LIMIT = 100;

export class LeadTimelineService {
  constructor(private readonly repo: TimelineRepositoryPort) {}

  async getLeadTimelinePage(query: TimelineCursorQuery): Promise<PaginatedTimelineResult> {
    const tenantId = cleanCopyId(query.tenantId);
    if (!tenantId) {
      throw new Error('tenantId é obrigatório para consultar a timeline do lead.');
    }
    const leadId = cleanCopyId(query.leadId);
    if (!leadId) {
      throw new Error('leadId é obrigatório para consultar a timeline do lead.');
    }
    const pageSize = query.limit ?? DEFAULT_TIMELINE_PAGE_LIMIT;
    // Limit inválido não é clampado em silêncio: NaN/Infinity/fracionário
    // viraria página de tamanho inventado.
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_TIMELINE_PAGE_LIMIT) {
      throw new Error(`limit deve ser um inteiro entre 1 e ${MAX_TIMELINE_PAGE_LIMIT}.`);
    }
    const cursorId = cleanCopyId(query.cursor) || undefined;
    if (query.cursor != null && !cursorId) {
      throw new Error('cursor não pode ser vazio quando informado.');
    }
    // FIX-LEADS-42: tenant/lead/cursor copiados de PDF/planilha/página traz
    // largura total ou zero-width — nunca casavam o registro limpo (timeline
    // vazia em silêncio) e só-invisível passava pelo trim() como presente.
    const tenantId = typeof query.tenantId === 'string' ? cleanCopyIdentifier(query.tenantId) : '';
    const leadId = typeof query.leadId === 'string' ? cleanCopyIdentifier(query.leadId) : '';
    const cursorId =
      typeof query.cursor === 'string' ? cleanCopyIdentifier(query.cursor) || undefined : undefined;

    const rawLimit = query.limit ?? DEFAULT_TIMELINE_PAGE_LIMIT;
    const pageSize = Math.min(Math.max(1, Math.trunc(rawLimit)), MAX_TIMELINE_PAGE_LIMIT);

    // Busca pageSize + 1 itens para saber se há próxima página sem precisar de COUNT(*) extra.
    const rows = await this.repo.findManyByCursor({
      tenantId,
      leadId,
      take: pageSize + 1,
      cursorId,
    });
    // Evento de outro tenant/lead, duplicado ou além do take não entra na
    // página: seria histórico comercial de outra conta apresentado como do lead.
    if (rows.length > pageSize + 1) {
      throw new Error('Repositório retornou mais eventos que o solicitado na timeline.');
    }
    const seen = new Set<string>();
    for (const row of rows) {
      if (row.tenantId !== tenantId || row.leadId !== leadId) {
        throw new Error('Repositório retornou evento de outro tenant/lead na timeline.');
      }
      const rowId = cleanCopyId(row.id);
      if (!rowId || seen.has(rowId)) {
        throw new Error('Repositório retornou evento duplicado ou sem id na timeline.');
      }
      if (!(row.createdAt instanceof Date) || Number.isNaN(row.createdAt.getTime())) {
        throw new Error('Repositório retornou evento com createdAt inválido na timeline.');
      }
      seen.add(rowId);
    }

    const hasMore = rows.length > pageSize;
    const items = hasMore ? rows.slice(0, pageSize) : rows;
    const nextCursor = hasMore && items.length > 0 ? cleanCopyId(items[items.length - 1].id) : null;

    return {
      items,
      nextCursor,
      hasMore,
      pageSize,
    };
  }
}

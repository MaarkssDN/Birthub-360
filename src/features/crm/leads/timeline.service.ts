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

export const DEFAULT_TIMELINE_PAGE_LIMIT = 20;
export const MAX_TIMELINE_PAGE_LIMIT = 100;

export class LeadTimelineService {
  constructor(private readonly repo: TimelineRepositoryPort) {}

  async getLeadTimelinePage(query: TimelineCursorQuery): Promise<PaginatedTimelineResult> {
    const tenantId = query.tenantId?.trim();
    if (!tenantId) {
      throw new Error('tenantId é obrigatório para consultar a timeline do lead.');
    }
    const leadId = query.leadId?.trim();
    if (!leadId) {
      throw new Error('leadId é obrigatório para consultar a timeline do lead.');
    }
    const pageSize = query.limit ?? DEFAULT_TIMELINE_PAGE_LIMIT;
    // Limit inválido não é clampado em silêncio: NaN/Infinity/fracionário
    // viraria página de tamanho inventado.
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_TIMELINE_PAGE_LIMIT) {
      throw new Error(`limit deve ser um inteiro entre 1 e ${MAX_TIMELINE_PAGE_LIMIT}.`);
    }
    const cursorId = query.cursor?.trim() ? query.cursor.trim() : undefined;
    if (query.cursor != null && !cursorId) {
      throw new Error('cursor não pode ser vazio quando informado.');
    }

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
      if (!row.id?.trim() || seen.has(row.id)) {
        throw new Error('Repositório retornou evento duplicado ou sem id na timeline.');
      }
      if (!(row.createdAt instanceof Date) || Number.isNaN(row.createdAt.getTime())) {
        throw new Error('Repositório retornou evento com createdAt inválido na timeline.');
      }
      seen.add(row.id);
    }

    const hasMore = rows.length > pageSize;
    const items = hasMore ? rows.slice(0, pageSize) : rows;
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return {
      items,
      nextCursor,
      hasMore,
      pageSize,
    };
  }
}

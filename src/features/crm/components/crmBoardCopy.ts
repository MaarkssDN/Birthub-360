import type { Lead, LeadStatus } from '../../../types/index.js';
import { cleanKanbanLeadCopyText } from './kanbanLeadCopy.js';

/**
 * FIX-PIPELINES-51: o agrupamento do CrmBoard comparava `lead.status` cru com as
 * colunas — snapshot legado/importado (ou cópia de PDF/planilha/página) com status
 * em largura total/zero-width sumia do quadro apesar de contar no filtro, e o funil
 * de negócios criava coluna duplicada para a mesma etapa nas duas grafias. Filtros
 * (dono/enriquecimento/temperatura/busca) e métricas também comparavam crus.
 * Identidade/rótulo/domínio casam a forma limpa; só-invisível vale como ausente.
 */
export const cleanCrmBoardCopyText = cleanKanbanLeadCopyText;

/** Status na forma da coluna conhecida; desconhecido/só-invisível não casa coluna. */
export function canonicalBoardStatus(
  status: string | null | undefined,
  columns: readonly LeadStatus[],
): LeadStatus | null {
  const clean = cleanCrmBoardCopyText(status);
  if (!clean) return null;
  return columns.find((column) => cleanCrmBoardCopyText(column) === clean) ?? null;
}

export function groupLeadsByBoardStatus(
  leads: readonly Lead[],
  columns: readonly LeadStatus[],
): Partial<Record<LeadStatus, Lead[]>> {
  const grouped: Partial<Record<LeadStatus, Lead[]>> = Object.fromEntries(
    columns.map((status) => [status, [] as Lead[]]),
  );
  for (const lead of leads) {
    const status = canonicalBoardStatus(lead.status, columns);
    if (status) grouped[status]?.push(lead);
  }
  return grouped;
}

export interface BoardLeadFilters {
  ownerFilter: string;
  enrichmentFilter: string;
  temperatureFilter: string;
  searchQuery: string;
}

export function filterBoardLeads(leads: readonly Lead[], filters: BoardLeadFilters): Lead[] {
  const ownerFilter = cleanCrmBoardCopyText(filters.ownerFilter);
  const enrichmentFilter = cleanCrmBoardCopyText(filters.enrichmentFilter);
  const temperatureFilter = cleanCrmBoardCopyText(filters.temperatureFilter);
  const query = cleanCrmBoardCopyText(filters.searchQuery).toLowerCase();
  return leads.filter((lead) => {
    if (ownerFilter && cleanCrmBoardCopyText(lead.owner) !== ownerFilter) return false;
    if (enrichmentFilter) {
      const status = cleanCrmBoardCopyText(lead.company?.enrichmentStatus) || 'Pendente';
      if (status !== enrichmentFilter) return false;
    }
    if (temperatureFilter && cleanCrmBoardCopyText(lead.temperature) !== temperatureFilter) {
      return false;
    }
    if (query) {
      const haystack = [lead.company?.tradeName, lead.company?.legalName, lead.contact?.name]
        .map((value) => cleanCrmBoardCopyText(value))
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function boardPipelineMetrics(leads: readonly Lead[]) {
  const totalAmount = leads.reduce((acc, lead) => {
    const amount =
      typeof lead.amount === 'string'
        ? Number(cleanCrmBoardCopyText(lead.amount))
        : Number(lead.amount);
    return acc + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  const hotLeads = leads.filter(
    (lead) => cleanCrmBoardCopyText(lead.temperature) === 'Quente',
  ).length;
  const enrichedCount = leads.filter(
    (lead) => cleanCrmBoardCopyText(lead.company?.enrichmentStatus) === 'Enriquecido',
  ).length;
  const winCount = leads.filter((lead) => {
    const status = cleanCrmBoardCopyText(lead.status);
    return status === 'Convertido em Oportunidade' || status === 'Negócios Ganhos';
  }).length;
  const winRate = leads.length > 0 ? Math.round((winCount / leads.length) * 100) : 0;
  return { totalAmount, totalCount: leads.length, hotLeads, enrichedCount, winRate };
}

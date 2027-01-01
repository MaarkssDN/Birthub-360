import { cleanKanbanLeadCopyText } from './kanbanLeadCopy.js';
export interface SavedViewFilters {
  owner?: string;
  q?: string;
}

export interface SavedViewItem {
  id: string;
  name: string;
  funnel: 'Lead' | 'Negocio';
  filters: SavedViewFilters;
  createdAt: string;
}

/**
 * FIX-PIPELINES-52: o painel de Saved Views do pipeline comparava/exibia cru o
 * snapshot recebido — view legada/importada (ou cópia de PDF/planilha/página) com
 * funil em largura total era descrita/aplicada como Leads, dono/busca em variante
 * não casavam o mapa de donos nem o board, nome/filtro só-invisível passava como
 * presente e a mesma view nas duas grafias renderizava duplicada. Identidade,
 * rótulo e domínio casam a forma limpa (NFKC dobra fullwidth/NBSP para ASCII,
 * zero-width/BOM/hífen suave removidos); só-invisível vale como ausente.
 */
export const cleanSavedViewCopyText = cleanKanbanLeadCopyText;

export function cleanSavedViewName(name: string | null | undefined): string {
  return cleanSavedViewCopyText(name);
}

export function normalizeSavedViewFilters(
  filters: SavedViewFilters | null | undefined,
): SavedViewFilters {
  const owner = cleanSavedViewCopyText(filters?.owner);
  const q = cleanSavedViewCopyText(filters?.q);
  return {
    ...(owner ? { owner } : {}),
    ...(q ? { q } : {}),
  };
}

export function normalizeSavedView(view: SavedViewItem): SavedViewItem {
  return {
    ...view,
    // Id só-invisível não tem forma limpa: preserva a grafia gravada como identidade
    // para a view não sumir nem colidir com outra quebrada.
    id: cleanSavedViewCopyText(view.id) || view.id,
    name: cleanSavedViewName(view.name),
    funnel: cleanSavedViewCopyText(view.funnel) === 'Negocio' ? 'Negocio' : 'Lead',
    filters: normalizeSavedViewFilters(view.filters),
    createdAt: cleanSavedViewCopyText(view.createdAt) || view.createdAt,
  };
}

export function normalizeSavedViews(views: readonly SavedViewItem[]): SavedViewItem[] {
  const seen = new Set<string>();
  const normalized: SavedViewItem[] = [];
  for (const view of views) {
    const clean = normalizeSavedView(view);
    if (seen.has(clean.id)) continue;
    seen.add(clean.id);
    normalized.push(clean);
  }
  return normalized;
}

export function describeSavedView(
  view: SavedViewItem,
  ownerNameById: Record<string, string>,
): string {
  const clean = normalizeSavedView(view);
  const parts = [clean.funnel === 'Lead' ? 'Leads' : 'Negócios'];
  if (clean.filters.owner) {
    const ownerName =
      ownerNameById[clean.filters.owner] ??
      Object.entries(ownerNameById).find(
        ([id]) => cleanSavedViewCopyText(id) === clean.filters.owner,
      )?.[1];
    parts.push(`dono: ${ownerName ?? clean.filters.owner}`);
  }
  if (clean.filters.q) {
    parts.push(`busca: "${clean.filters.q}"`);
  }
  return parts.join(' · ');
}

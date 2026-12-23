/**
 * Aplica o `CommercialIntelligenceFilter` (owner/source/ICP/produto/empresa) sobre negócios já
 * pontuados (`ScoredDeal`) — único ponto de "escopo" reaproveitado por todos os relatórios, para
 * que um filtro nunca seja interpretado de forma diferente em duas telas.
 */

import type { CommercialIntelligenceFilter } from '../../domain/CommercialIntelligence.js';
import { cleanHistoryId, type ScoredDeal } from './dealScoring.js';

export function applyScope(
  scored: ScoredDeal[],
  filter: CommercialIntelligenceFilter,
): ScoredDeal[] {
  // Artefato de cópia (fullwidth/zero-width): filtro e negócio casam a forma limpa nos dois
  // lados; filtro informado só-invisível não alarga o escopo — devolve vazio (fail-closed).
  const owner = cleanHistoryId(filter.owner);
  const source = cleanHistoryId(filter.source);
  const icp = cleanHistoryId(filter.icp);
  const product = cleanHistoryId(filter.product);
  const company = cleanHistoryId(filter.company);
  if (
    (filter.owner && !owner) ||
    (filter.source && !source) ||
    (filter.icp && !icp) ||
    (filter.product && !product) ||
    (filter.company && !company)
  ) {
    return [];
  }
  return scored.filter((s) => {
    if (owner && cleanHistoryId(s.deal.owner) !== owner) return false;
    if (source && cleanHistoryId(s.deal.source) !== source) return false;
    // O ICP / Produto ainda não estão em DealRow, precisaremos adicioná-los no findDeals.
    if (icp && cleanHistoryId(s.deal.icp) !== icp) return false;
    if (product && !s.deal.productSkus?.some((sku) => cleanHistoryId(sku) === product))
      return false;
    if (company && cleanHistoryId(s.deal.companyName) !== company) return false;
    return true;
  });
}

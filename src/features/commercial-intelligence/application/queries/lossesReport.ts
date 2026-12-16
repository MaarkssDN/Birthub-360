/**
 * Motivos de perda (Fase 7) — orquestra `loadScoredDeals`/escopo e delega a classificação de cada
 * motivo bruto para `lossTaxonomy.ts` (única fonte da taxonomia).
 */

import type {
  CommercialIntelligenceFilter,
  CommercialIntelligenceRepository,
  LossAnalysis,
} from '../../domain/CommercialIntelligence.js';
import { classifyLossReason } from '../lossTaxonomy.js';
import { loadScoredDeals } from '../scoring/dealScoring.js';
import { applyScope } from '../scoring/scopeFilter.js';
import { roundMoney } from '../shared/mathUtils.js';
import { monthRange } from '../shared/period.js';
import { isInReportingCurrency, reportingCurrencyOf } from '../shared/reportingCurrency.js';

export async function buildLosses(
  repository: CommercialIntelligenceRepository,
  organizationId: string,
  filter: CommercialIntelligenceFilter,
  now: Date,
): Promise<LossAnalysis> {
  const { start, end } = monthRange(filter.month);
  const [{ scored }, goal] = await Promise.all([
    loadScoredDeals(repository, organizationId, now),
    repository.getGoal(organizationId, filter.month, 'NEW_MRR'),
  ]);
  const reportingCurrency = reportingCurrencyOf(goal?.currency);
  const inScope = applyScope(scored, filter);
  const lost = inScope
    .filter(
      (s) =>
        s.deal.stageIsLost && s.deal.closedAt && s.deal.closedAt >= start && s.deal.closedAt < end,
    )
    .map((s) => s.deal);

  const byReasonMap = new Map<string, { count: number; amount: number }>();
  for (const deal of lost) {
    const bucket = classifyLossReason(deal.lossReason);
    const entry = byReasonMap.get(bucket) ?? { count: 0, amount: 0 };
    entry.count += 1;
    if (isInReportingCurrency(deal.currency, reportingCurrency)) entry.amount += deal.amount;
    byReasonMap.set(bucket, entry);
  }

  return {
    period: filter.month,
    totalCount: lost.length,
    totalAmount: roundMoney(
      lost
        .filter((d) => isInReportingCurrency(d.currency, reportingCurrency))
        .reduce((sum, d) => sum + d.amount, 0),
    ),
    reportingCurrency,
    excludedByCurrencyCount: lost.filter(
      (d) => !isInReportingCurrency(d.currency, reportingCurrency),
    ).length,
    byReason: [...byReasonMap.entries()]
      .map(([reason, v]) => ({ reason, count: v.count, amount: roundMoney(v.amount) }))
      .sort((a, b) => b.amount - a.amount),
    sampleObservations: lost.slice(0, 20).map((d) => ({
      leadId: d.id,
      title: d.title,
      reason: classifyLossReason(d.lossReason),
      observation: d.lossObservation ?? d.lossReason,
    })),
  };
}

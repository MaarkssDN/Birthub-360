/**
 * Eficiência (Fase 4) — Win Rate, ticket médio, ciclo de venda e funil de conversão (snapshot atual
 * + alcance histórico real via `LeadStageHistory`, seção 12). Também SLA de primeiro contato e
 * concentração de receita (top 10 clientes) — achados reais confirmados ao comparar com o
 * protótipo standalone `Acompanhamento-Comercial-Birth Hub 360-e-Total-Trac` (ferramenta de relatórios
 * 100% client-side sobre Bitrix): essas duas métricas não tinham nenhum equivalente neste módulo,
 * mesmo já rodando sobre dados nativos (Postgres) em vez de reconsultar o Bitrix a cada relatório.
 */

import type {
  CommercialIntelligenceFilter,
  CommercialIntelligenceRepository,
  FirstContactSlaStats,
  FunnelStageConversion,
  PerformanceMetrics,
  PipelineVelocityStats,
  RevenueConcentrationClient,
  RevenueConcentrationStats,
} from '../../domain/CommercialIntelligence.js';
import { checkEligibility, isDealOpen, STAGE_AGING_CRITICAL_DAYS } from '../pipelineEligibility.js';
import {
  buildStageDurationStats,
  loadScoredDeals,
  type ScoredDeal,
} from '../scoring/dealScoring.js';
import { applyScope } from '../scoring/scopeFilter.js';
import {
  computeHistoricalStageReach,
  countAdvancedTransitions,
} from '../scoring/stageHistoryAnalytics.js';
import { daysBetween, mean, median, roundMoney } from '../shared/mathUtils.js';
import { monthRange } from '../shared/period.js';
import { isInReportingCurrency, reportingCurrencyOf } from '../shared/reportingCurrency.js';

/** Meta de horas até o primeiro contato — mesmo tipo de constante documentada de
 * `STAGE_AGING_CRITICAL_DAYS`, não um valor fabricado por relatório. Sem meta cadastrada por
 * organização hoje neste produto (diferente de `CommercialGoal`, que só cobre metas de receita) —
 * 24h é o padrão de mercado para primeiro contato comercial B2B, usado só para classificar
 * "dentro"/"fora" da meta, nunca para fabricar um valor de horas. */
const FIRST_CONTACT_SLA_TARGET_HOURS = 24;

function buildFirstContactSla(
  createdInPeriod: ScoredDeal[],
  firstActivityDates: Map<string, Date>,
): FirstContactSlaStats {
  const hoursSamples: number[] = [];
  let leadsWithoutContact = 0;
  for (const s of createdInPeriod) {
    const firstActivityAt = firstActivityDates.get(s.deal.id);
    if (!firstActivityAt) {
      leadsWithoutContact += 1;
      continue;
    }
    const hours = (firstActivityAt.getTime() - s.deal.createdAt.getTime()) / (60 * 60 * 1000);
    // Atividade concluída registrada com data anterior à criação do lead é dado inconsistente do
    // CRM (import/backfill), não um "contato antes de existir" — exclui da amostra em vez de
    // fabricar uma SLA negativa.
    if (hours >= 0) hoursSamples.push(hours);
  }
  const withinTarget = hoursSamples.filter((h) => h <= FIRST_CONTACT_SLA_TARGET_HOURS).length;
  return {
    meanHours: mean(hoursSamples),
    medianHours: median(hoursSamples),
    sampleSize: hoursSamples.length,
    leadsWithoutContact,
    withinTargetPct:
      hoursSamples.length > 0 ? roundMoney((withinTarget / hoursSamples.length) * 100) : null,
    targetHours: FIRST_CONTACT_SLA_TARGET_HOURS,
  };
}

/**
 * Pipeline Velocity — quanto de receita o pipeline aberto tende a gerar por dia, combinando
 * quantidade, taxa de conversão histórica, ticket médio e tempo de ciclo em um único número
 * (Fórmula clássica de Sales Velocity). Nunca fabrica um valor quando falta qualquer uma das 4
 * entradas — mesma disciplina de Forecast/Commit/Health Score.
 */
function buildPipelineVelocity(
  openCount: number,
  winRatePct: number | null,
  averageOpenDealValue: number | null,
  salesCycleMedianDays: number | null,
): PipelineVelocityStats {
  const hasAllInputs =
    winRatePct != null &&
    averageOpenDealValue != null &&
    salesCycleMedianDays != null &&
    salesCycleMedianDays > 0;

  return {
    value: hasAllInputs
      ? roundMoney((openCount * (winRatePct / 100) * averageOpenDealValue) / salesCycleMedianDays)
      : null,
    openOpportunities: openCount,
    winRatePct,
    averageOpenDealValue,
    salesCycleMedianDays,
  };
}

function buildRevenueConcentration(wonInPeriod: ScoredDeal[]): RevenueConcentrationStats {
  const byCompany = new Map<
    string,
    { companyId: string | null; companyName: string | null; amount: number }
  >();
  for (const s of wonInPeriod) {
    const key = s.deal.companyId ?? `sem-empresa:${s.deal.id}`;
    const entry = byCompany.get(key) ?? {
      companyId: s.deal.companyId,
      companyName: s.deal.companyName,
      amount: 0,
    };
    entry.amount += s.deal.amount;
    byCompany.set(key, entry);
  }
  const totalWonAmount = roundMoney(wonInPeriod.reduce((sum, s) => sum + s.deal.amount, 0));
  const sorted = [...byCompany.values()].sort((a, b) => b.amount - a.amount);
  const top10 = sorted.slice(0, 10);
  const topClients: RevenueConcentrationClient[] = top10.map((c) => ({
    companyId: c.companyId,
    companyName: c.companyName,
    amount: roundMoney(c.amount),
    pct: totalWonAmount > 0 ? roundMoney((c.amount / totalWonAmount) * 100) : 0,
  }));
  const top10Amount = top10.reduce((sum, c) => sum + c.amount, 0);
  return {
    topClients,
    top10Pct: totalWonAmount > 0 ? roundMoney((top10Amount / totalWonAmount) * 100) : null,
    totalWonAmount,
  };
}

export async function buildPerformance(
  repository: CommercialIntelligenceRepository,
  organizationId: string,
  filter: CommercialIntelligenceFilter,
  now: Date,
): Promise<PerformanceMetrics> {
  const { start, end } = monthRange(filter.month);
  const [{ scored, stages, history }, goal] = await Promise.all([
    loadScoredDeals(repository, organizationId, now),
    repository.getGoal(organizationId, filter.month, 'NEW_MRR'),
  ]);
  const reportingCurrency = reportingCurrencyOf(goal?.currency);
  const inCurrency = (s: ScoredDeal) => isInReportingCurrency(s.deal.currency, reportingCurrency);
  const inScope = applyScope(scored, filter);
  const excludedByCurrencyCount = inScope.filter((s) => !inCurrency(s)).length;

  const createdInPeriod = inScope.filter(
    (s) => s.deal.createdAt >= start && s.deal.createdAt < end,
  );
  const closedInPeriod = inScope.filter(
    (s) =>
      (s.deal.stageIsWon || s.deal.stageIsLost) &&
      s.deal.closedAt &&
      s.deal.closedAt >= start &&
      s.deal.closedAt < end,
  );
  const won = closedInPeriod.filter((s) => s.deal.stageIsWon);

  const firstActivityDates = await repository.findFirstCompletedActivityDates(
    organizationId,
    createdInPeriod.map((s) => s.deal.id),
  );
  const firstContactSla = buildFirstContactSla(createdInPeriod, firstActivityDates);
  const revenueConcentration = buildRevenueConcentration(won.filter(inCurrency));
  const lost = closedInPeriod.filter((s) => s.deal.stageIsLost);
  const open = inScope.filter((s) => isDealOpen(s.deal));
  const eligible = open.filter((s) => checkEligibility(s.deal, now, s.daysInCurrentStage).eligible);
  const stalled = open.filter((s) => s.agingDays > STAGE_AGING_CRITICAL_DAYS);
  const atRisk = open.filter(
    (s) => s.forecast.tier === 'Upside' || s.forecast.negativeFactors.length >= 2,
  );

  const advanced = countAdvancedTransitions(history, start, end);

  const winRate =
    won.length + lost.length > 0
      ? roundMoney((won.length / (won.length + lost.length)) * 100)
      : null;

  // Ticket médio só na moeda de reporte (numerador e denominador).
  const avg = (rows: ScoredDeal[]) => {
    const inCur = rows.filter(inCurrency);
    return inCur.length > 0
      ? roundMoney(inCur.reduce((s, r) => s + r.deal.amount, 0) / inCur.length)
      : null;
  };

  const cycleDays = closedInPeriod
    .filter((s) => s.deal.closedAt)
    .map((s) => daysBetween(s.deal.createdAt, s.deal.closedAt as Date))
    .filter((d) => d >= 0);

  const pipelineVelocity = buildPipelineVelocity(
    open.length,
    winRate,
    avg(open),
    median(cycleDays),
  );

  const durationStats = buildStageDurationStats(history);
  const openStages = stages
    .filter((stage) => !stage.isWon && !stage.isLost)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const wonCount = scored.filter((s) => s.deal.stageIsWon).length;
  const wonAmount = roundMoney(
    scored
      .filter((s) => s.deal.stageIsWon && inCurrency(s))
      .reduce((sum, s) => sum + s.deal.amount, 0),
  );

  const countByStage = new Map<string, { count: number; amount: number }>();
  for (const s of open) {
    if (!s.deal.pipelineStageId) continue;
    const entry = countByStage.get(s.deal.pipelineStageId) ?? { count: 0, amount: 0 };
    entry.count += 1;
    if (inCurrency(s)) entry.amount += s.deal.amount;
    countByStage.set(s.deal.pipelineStageId, entry);
  }

  const historicalReach = computeHistoricalStageReach(inScope, history, openStages, (deal) =>
    isInReportingCurrency(deal.currency, reportingCurrency),
  );

  const cumulative: FunnelStageConversion[] = openStages.map((stage, index) => {
    const downstream = openStages.slice(index).reduce(
      (sum, s2) => {
        const bucket = countByStage.get(s2.id) ?? { count: 0, amount: 0 };
        return { count: sum.count + bucket.count, amount: sum.amount + bucket.amount };
      },
      { count: 0, amount: 0 },
    );
    const reach = historicalReach.get(stage.id) ?? { count: 0, amount: 0 };
    return {
      stageId: stage.id,
      label: stage.name,
      sortOrder: stage.sortOrder,
      count: downstream.count + wonCount,
      amount: roundMoney(downstream.amount + wonAmount),
      conversionFromPrevious: null,
      averageDaysInStage:
        durationStats.get(stage.id) != null
          ? roundMoney(durationStats.get(stage.id) as number)
          : null,
      historicalReachedCount: reach.count,
      historicalReachedAmount: reach.amount,
      historicalConversionFromPrevious: null,
    };
  });
  for (let i = 1; i < cumulative.length; i++) {
    cumulative[i].conversionFromPrevious =
      cumulative[i - 1].count > 0
        ? roundMoney((cumulative[i].count / cumulative[i - 1].count) * 100)
        : null;
    cumulative[i].historicalConversionFromPrevious =
      cumulative[i - 1].historicalReachedCount > 0
        ? roundMoney(
            (cumulative[i].historicalReachedCount / cumulative[i - 1].historicalReachedCount) * 100,
          )
        : null;
  }

  const funnelHistoricalTrackingSince =
    history.length > 0
      ? history
          .reduce((min, h) => (h.enteredAt < min ? h.enteredAt : min), history[0].enteredAt)
          .toISOString()
      : null;

  return {
    period: filter.month,
    winRate,
    wonCount: won.length,
    lostCount: lost.length,
    opportunities: {
      open: open.length,
      createdInPeriod: createdInPeriod.length,
      won: won.length,
      lost: lost.length,
      advanced,
      stalled: stalled.length,
      eligible: eligible.length,
      commit: open.filter((s) => s.forecast.tier === 'Commit').length,
      bestCase: open.filter((s) => s.forecast.tier === 'BestCase').length,
      atRisk: atRisk.length,
    },
    averageTicket: {
      created: avg(createdInPeriod),
      open: avg(open),
      won: avg(won),
      lost: avg(lost),
    },
    salesCycle: {
      meanDays: mean(cycleDays),
      medianDays: median(cycleDays),
      sampleSize: cycleDays.length,
    },
    pipelineVelocity,
    funnel: cumulative,
    funnelHistoricalTrackingSince,
    firstContactSla,
    revenueConcentration,
    reportingCurrency,
    excludedByCurrencyCount,
  };
}

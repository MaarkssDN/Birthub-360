import { createHash } from 'node:crypto';
import {
  calculateWeightedForecast,
  computeEffectiveStageProbability,
  type StageHistoricalConversion,
} from './forecast.service.js';

/**
 * Agente 46 · Sofia — Envelope auditável de forecast (fatia 1, shadow).
 *
 * Não é um quarto motor e não muda nenhum número exibido: recebe os inputs já
 * resolvidos pelos motores existentes e devolve, lado a lado, os totais das
 * três definições que hoje coexistem sem reconciliação —
 *   A-tier (commercial-intelligence): fechado no período + Commit/BestCase
 *     pelo valor cheio + Pipeline ponderado + Upside zero. Na variante
 *     `current`, abertos entram sem filtro de data prevista (comportamento
 *     atual do overview); na variante `period`, só abertos com
 *     `expectedCloseAt` dentro do período.
 *   Valor esperado: fechado no período + Σ probabilidade × valor dos abertos
 *     do período.
 *   B-ponderado (predictability): Σ probabilidade × valor de todos os abertos.
 *   C-histórico (crm/forecast): `calculateWeightedForecast` — todos os ganhos
 *     + abertos ponderados pela conversão histórica da etapa.
 * — com contribuição por deal, buckets de exclusão com motivo e `inputHash`
 * (SHA-256 do JSON canônico dos inputs) para reproduzir o cálculo depois.
 *
 * Ausência nunca vira número silencioso aqui: etapa desconhecida não ganha
 * 0,25, probabilidade ausente/fora da faixa não vira 0 e valor inválido não
 * vira 0 — cada caso cai num bucket nomeado e fica fora dos totais que
 * dependem dele. Dinheiro é sempre centavos inteiros; moeda divergente da
 * moeda do envelope é excluída, nunca somada.
 */

export type ForecastAuditTier = 'Commit' | 'BestCase' | 'Pipeline' | 'Upside';

export type ForecastAuditBucketReason =
  | 'incluido_periodo'
  | 'fora_do_periodo'
  | 'sem_data_prevista'
  | 'ganho_fora_do_periodo'
  | 'ganho_sem_data'
  | 'perdido'
  | 'etapa_desconhecida'
  | 'sem_probabilidade'
  | 'valor_invalido'
  | 'moeda_divergente';

export interface ForecastAuditDealInput {
  id: string;
  stageId: string;
  /** Valor em centavos inteiros. Não-finito, negativo ou fracionário = bucket `valor_invalido`. */
  valueCents: number;
  status: 'OPEN' | 'WON' | 'LOST';
  /** Default: moeda do envelope. Divergente = bucket `moeda_divergente`. */
  currency?: string;
  /**
   * Probabilidade já pontuada pelo motor A (0–100). `null`/ausente ou fora da
   * faixa = bucket `sem_probabilidade` (fora de A/B, dentro de C).
   */
  probabilityPercent?: number | null;
  /** Origem da probabilidade: 'etapa' | 'ajustes' | 'default' | texto livre do chamador. */
  probabilityOrigin?: string;
  expectedCloseAt?: string | null;
  closedAt?: string | null;
}

export interface ForecastAuditParams {
  organizationId: string;
  /** Período mensal 'YYYY-MM' (rótulo; a janela real é periodStart/periodEnd). */
  period: string;
  /** Janela do período [periodStart, periodEnd) em ISO, já resolvida no timezone. */
  periodStart: string;
  periodEnd: string;
  asOf: string;
  timezone?: string;
  rulesVersion: string;
  currency?: string;
  goalCents?: number | null;
  /** Métrica declarada da meta (ex.: 'NEW_MRR'); ecoada e hasheada. */
  goalMetric?: string | null;
  /**
   * Unidade declarada do valor dos deals (ex.: 'NEW_MRR' | 'DEAL_AMOUNT').
   * Divergência com `goalMetric` gera aviso semântico, nunca correção silenciosa.
   */
  amountUnit?: string | null;
  /** Escopo/filtros aplicados por quem resolveu os inputs (ecoado e hasheado). */
  scope?: Record<string, string | number | boolean | null>;
  deals: readonly ForecastAuditDealInput[];
  stages: readonly StageHistoricalConversion[];
}

export interface ForecastAuditContribution {
  dealId: string;
  stageId: string;
  status: ForecastAuditDealInput['status'];
  valueCents: number;
  tier: ForecastAuditTier | null;
  probabilityPercent: number | null;
  probabilityOrigin: string | null;
  /** Probabilidade efetiva histórica da etapa (0–1); null se etapa desconhecida. */
  historicalProbability: number | null;
  /** Contribuição ao A-tier `current` (abertos sem filtro de data). */
  tierCurrentCents: number;
  /** Contribuição ao A-tier `period` (abertos só com data prevista no período). */
  tierPeriodCents: number;
  /** Contribuição ao valor esperado do período (fechado cheio + Σ p·valor). */
  expectedPeriodCents: number;
  /** Contribuição ao B-ponderado (todos os abertos). */
  weightedAllOpenCents: number;
  /** Contribuição ao C-histórico por deal (arredondada por deal; ver residual). */
  historicalCents: number;
  /** tierPeriod − expectedPeriod deste deal: explica a descontinuidade de tier. */
  tierAdjustmentCents: number;
  buckets: ForecastAuditBucketReason[];
}

export interface ForecastAuditBucket {
  reason: ForecastAuditBucketReason;
  count: number;
  grossCents: number;
  dealIds: string[];
}

export interface ForecastAuditEnvelope {
  organizationId: string;
  period: string;
  periodStart: string;
  periodEnd: string;
  asOf: string;
  timezone: string;
  rulesVersion: string;
  currency: string;
  scope: Record<string, string | number | boolean | null>;
  inputHash: string;
  goalCents: number | null;
  goalMetric: string | null;
  amountUnit: string | null;
  /**
   * Avisos de semântica não confirmada (ex.: meta NEW_MRR × valor do deal sem
   * unidade declarada). Attainment continua calculado, mas marcado.
   */
  semanticWarnings: string[];
  totals: {
    closedWonPeriodCents: number;
    grossOpenCents: number;
    /** A como o overview calcula hoje: abertos sem filtro de data prevista. */
    forecastTierCurrentCents: number;
    /** A restrito a abertos com data prevista no período. */
    forecastTierPeriodCents: number;
    expectedValuePeriodCents: number;
    /** B: Σ p·valor de todos os abertos com probabilidade. */
    weightedAllOpenCents: number;
    /** C: calculateWeightedForecast (ganhos todos + abertos por conversão histórica). */
    historicalProjectedCents: number;
    /**
     * C agrupa por etapa antes de arredondar; contribuições por deal arredondam
     * por deal. Residual = total C − Σ contribuições históricas (centavos).
     */
    historicalRoundingResidualCents: number;
    /** forecastTierPeriod − expectedValuePeriod = Σ tierAdjustmentCents. */
    tierAdjustmentTotalCents: number;
  };
  /** total / meta por definição; null sem meta válida. */
  attainment: {
    forecastTierCurrent: number | null;
    forecastTierPeriod: number | null;
    expectedValuePeriod: number | null;
    historicalProjected: number | null;
  };
  buckets: ForecastAuditBucket[];
  contributions: ForecastAuditContribution[];
}

const TIER_THRESHOLDS = { commit: 70, bestCase: 40, pipeline: 10 } as const;

function tierFor(probabilityPercent: number): ForecastAuditTier {
  if (probabilityPercent >= TIER_THRESHOLDS.commit) return 'Commit';
  if (probabilityPercent >= TIER_THRESHOLDS.bestCase) return 'BestCase';
  if (probabilityPercent >= TIER_THRESHOLDS.pipeline) return 'Pipeline';
  return 'Upside';
}

function tierContributionCents(
  tier: ForecastAuditTier,
  valueCents: number,
  probabilityPercent: number,
): number {
  if (tier === 'Commit' || tier === 'BestCase') return valueCents;
  if (tier === 'Pipeline') return Math.round((valueCents * probabilityPercent) / 100);
  return 0;
}

function parseDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function canonical(value: unknown): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) return `__${String(value)}__`;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  return value ?? null;
}

function inputHash(params: ForecastAuditParams, currency: string, timezone: string): string {
  const payload = canonical({
    organizationId: params.organizationId,
    period: params.period,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    asOf: params.asOf,
    timezone,
    rulesVersion: params.rulesVersion,
    currency,
    goalCents: params.goalCents ?? null,
    goalMetric: params.goalMetric ?? null,
    amountUnit: params.amountUnit ?? null,
    scope: params.scope ?? {},
    deals: [...params.deals].sort((a, b) => a.id.localeCompare(b.id)),
    stages: [...params.stages].sort((a, b) => a.stageId.localeCompare(b.stageId)),
  });
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function buildForecastAuditEnvelope(params: ForecastAuditParams): ForecastAuditEnvelope {
  const currency = params.currency ?? 'BRL';
  const timezone = params.timezone ?? 'America/Sao_Paulo';
  const start = parseDate(params.periodStart);
  const end = parseDate(params.periodEnd);
  if (start === null || end === null || start >= end) {
    throw new RangeError('periodStart/periodEnd inválidos: esperado janela [start, end) não vazia');
  }

  const stageMap = new Map<string, StageHistoricalConversion>();
  for (const stage of params.stages) stageMap.set(stage.stageId, stage);

  const bucketMap = new Map<ForecastAuditBucketReason, ForecastAuditBucket>();
  const addBucket = (reason: ForecastAuditBucketReason, dealId: string, grossCents: number) => {
    const bucket = bucketMap.get(reason) ?? { reason, count: 0, grossCents: 0, dealIds: [] };
    bucket.count += 1;
    bucket.grossCents += grossCents;
    bucket.dealIds.push(dealId);
    bucketMap.set(reason, bucket);
  };

  const contributions: ForecastAuditContribution[] = [];
  const historicalDeals: {
    id: string;
    stageId: string;
    valueCents: number;
    status: 'OPEN' | 'WON' | 'LOST';
  }[] = [];
  let closedWonPeriodCents = 0;
  let grossOpenCents = 0;

  const sortedDeals = [...params.deals].sort((a, b) => a.id.localeCompare(b.id));
  for (const deal of sortedDeals) {
    const buckets: ForecastAuditBucketReason[] = [];
    const validValue =
      Number.isFinite(deal.valueCents) && deal.valueCents >= 0 && Number.isInteger(deal.valueCents);
    const valueCents = validValue ? deal.valueCents : 0;
    if (!validValue) buckets.push('valor_invalido');
    const divergentCurrency = (deal.currency ?? currency) !== currency;
    if (divergentCurrency) buckets.push('moeda_divergente');
    const excluded = !validValue || divergentCurrency;

    const stage = stageMap.get(deal.stageId);
    const historicalProbability = stage ? computeEffectiveStageProbability(stage) : null;
    if (!stage && deal.status === 'OPEN') buckets.push('etapa_desconhecida');

    const probability =
      deal.probabilityPercent != null &&
      Number.isFinite(deal.probabilityPercent) &&
      deal.probabilityPercent >= 0 &&
      deal.probabilityPercent <= 100
        ? deal.probabilityPercent
        : null;
    if (probability === null && deal.status === 'OPEN' && !excluded) {
      buckets.push('sem_probabilidade');
    }
    const tier = probability === null ? null : tierFor(probability);

    let tierCurrentCents = 0;
    let tierPeriodCents = 0;
    let expectedPeriodCents = 0;
    let weightedAllOpenCents = 0;
    let historicalCents = 0;

    if (!excluded && deal.status === 'LOST') {
      buckets.push('perdido');
    } else if (!excluded && deal.status === 'WON') {
      const closedAt = parseDate(deal.closedAt);
      if (closedAt === null) buckets.push('ganho_sem_data');
      else if (closedAt < start || closedAt >= end) buckets.push('ganho_fora_do_periodo');
      else {
        buckets.push('incluido_periodo');
        closedWonPeriodCents += valueCents;
        tierCurrentCents = valueCents;
        tierPeriodCents = valueCents;
        expectedPeriodCents = valueCents;
      }
      // C conta todos os ganhos, com ou sem data no período (semântica atual).
      historicalCents = valueCents;
      historicalDeals.push({ id: deal.id, stageId: deal.stageId, valueCents, status: 'WON' });
    } else if (!excluded && deal.status === 'OPEN') {
      grossOpenCents += valueCents;
      const expectedCloseAt = parseDate(deal.expectedCloseAt);
      const inPeriod =
        expectedCloseAt !== null && expectedCloseAt >= start && expectedCloseAt < end;
      if (expectedCloseAt === null) buckets.push('sem_data_prevista');
      else if (!inPeriod) buckets.push('fora_do_periodo');
      else buckets.push('incluido_periodo');

      if (probability !== null && tier !== null) {
        tierCurrentCents = tierContributionCents(tier, valueCents, probability);
        weightedAllOpenCents = Math.round((valueCents * probability) / 100);
        if (inPeriod) {
          tierPeriodCents = tierCurrentCents;
          expectedPeriodCents = weightedAllOpenCents;
        }
      }
      if (historicalProbability !== null) {
        historicalCents = Math.round(valueCents * historicalProbability);
        historicalDeals.push({ id: deal.id, stageId: deal.stageId, valueCents, status: 'OPEN' });
      }
    }

    for (const reason of buckets) addBucket(reason, deal.id, valueCents);
    contributions.push({
      dealId: deal.id,
      stageId: deal.stageId,
      status: deal.status,
      valueCents,
      tier,
      probabilityPercent: probability,
      probabilityOrigin: probability === null ? null : (deal.probabilityOrigin ?? 'nao_informada'),
      historicalProbability,
      tierCurrentCents,
      tierPeriodCents,
      expectedPeriodCents,
      weightedAllOpenCents,
      historicalCents,
      tierAdjustmentCents: tierPeriodCents - expectedPeriodCents,
      buckets,
    });
  }

  const sum = (pick: (c: ForecastAuditContribution) => number) =>
    contributions.reduce((acc, c) => acc + pick(c), 0);
  const historical = calculateWeightedForecast(historicalDeals, params.stages);
  const goalCents =
    params.goalCents != null && Number.isFinite(params.goalCents) && params.goalCents > 0
      ? params.goalCents
      : null;
  const ratio = (total: number) => (goalCents === null ? null : total / goalCents);

  const totals = {
    closedWonPeriodCents,
    grossOpenCents,
    forecastTierCurrentCents: sum((c) => c.tierCurrentCents),
    forecastTierPeriodCents: sum((c) => c.tierPeriodCents),
    expectedValuePeriodCents: sum((c) => c.expectedPeriodCents),
    weightedAllOpenCents: sum((c) => c.weightedAllOpenCents),
    historicalProjectedCents: historical.projectedTotalRevenueCents,
    historicalRoundingResidualCents:
      historical.projectedTotalRevenueCents - sum((c) => c.historicalCents),
    tierAdjustmentTotalCents: sum((c) => c.tierAdjustmentCents),
  };

  return {
    organizationId: params.organizationId,
    period: params.period,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    asOf: params.asOf,
    timezone,
    rulesVersion: params.rulesVersion,
    currency,
    scope: params.scope ?? {},
    inputHash: inputHash(params, currency, timezone),
    goalCents,
    goalMetric: params.goalMetric ?? null,
    amountUnit: params.amountUnit ?? null,
    semanticWarnings:
      goalCents !== null && (params.goalMetric ?? null) !== (params.amountUnit ?? null)
        ? ['meta_e_valor_do_deal_com_unidades_divergentes_ou_nao_declaradas']
        : [],
    totals,
    attainment: {
      forecastTierCurrent: ratio(totals.forecastTierCurrentCents),
      forecastTierPeriod: ratio(totals.forecastTierPeriodCents),
      expectedValuePeriod: ratio(totals.expectedValuePeriodCents),
      historicalProjected: ratio(totals.historicalProjectedCents),
    },
    buckets: [...bucketMap.values()].sort((a, b) => a.reason.localeCompare(b.reason)),
    contributions,
  };
}

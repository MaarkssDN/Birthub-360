export interface ForecastDealInput {
  id: string;
  tenantId: string;
  stageId: string;
  valueCents: number;
  status: 'OPEN' | 'WON' | 'LOST';
}

export interface StageHistoricalConversion {
  tenantId: string;
  stageId: string;
  defaultProbability: number;
  historicalEnteredCount: number;
  historicalWonCount: number;
}

export interface StageForecastBreakdown {
  stageId: string;
  openDealsCount: number;
  grossValueCents: number;
  effectiveConversionProbability: number;
  weightedValueCents: number;
}

export interface WeightedForecastSummary {
  tenantId: string | null;
  totalOpenDeals: number;
  grossPipelineCents: number;
  weightedForecastCents: number;
  closedWonCents: number;
  projectedTotalRevenueCents: number;
  stages: StageForecastBreakdown[];
}

const MIN_HISTORICAL_SAMPLE_SIZE = 10;
const VALID_STATUSES = new Set(['OPEN', 'WON', 'LOST']);

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Forecast inválido: ${field} é obrigatório.`);
  }
  return value;
}

function validateStage(stage: StageHistoricalConversion): void {
  requireNonEmpty(stage.tenantId, 'tenantId da etapa');
  requireNonEmpty(stage.stageId, 'stageId');
  if (
    !Number.isFinite(stage.defaultProbability) ||
    stage.defaultProbability < 0 ||
    stage.defaultProbability > 1
  ) {
    throw new Error(`Forecast inválido: defaultProbability fora de 0..1 na etapa ${stage.stageId}.`);
  }
  for (const [field, value] of [
    ['historicalEnteredCount', stage.historicalEnteredCount],
    ['historicalWonCount', stage.historicalWonCount],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`Forecast inválido: ${field} deve ser inteiro >= 0 na etapa ${stage.stageId}.`);
    }
  }
  if (stage.historicalWonCount > stage.historicalEnteredCount) {
    throw new Error(
      `Forecast inválido: historicalWonCount maior que historicalEnteredCount na etapa ${stage.stageId}.`,
    );
  }
}

export function computeEffectiveStageProbability(stage: StageHistoricalConversion): number {
  validateStage(stage);
  const fallback = stage.defaultProbability;
  if (stage.historicalEnteredCount === 0) {
    return fallback;
  }
  const historicalRate = stage.historicalWonCount / stage.historicalEnteredCount;
  const credibility = Math.min(1, stage.historicalEnteredCount / MIN_HISTORICAL_SAMPLE_SIZE);
  const blended = credibility * historicalRate + (1 - credibility) * fallback;
  return Number(blended.toFixed(4));
}

/**
 * Forecast ponderado de UM tenant. Entrada mista ou inconsistente falha
 * explicitamente — nunca é mascarada com clamp, descarte silencioso ou
 * contagem duplicada, porque isso fabricaria receita projetada.
 */
export function calculateWeightedForecast(
  deals: readonly ForecastDealInput[],
  stages: readonly StageHistoricalConversion[],
): WeightedForecastSummary {
  const stageMap = new Map<string, StageHistoricalConversion>();
  let tenantId: string | null = null;

  for (const stage of stages) {
    validateStage(stage);
    if (tenantId === null) tenantId = stage.tenantId;
    if (stage.tenantId !== tenantId) {
      throw new Error('Forecast inválido: etapas de tenants diferentes na mesma projeção.');
    }
    if (stageMap.has(stage.stageId)) {
      throw new Error(`Forecast inválido: stageId duplicado (${stage.stageId}).`);
    }
    stageMap.set(stage.stageId, stage);
  }

  let closedWonCents = 0;
  let totalOpenDeals = 0;
  let grossPipelineCents = 0;
  let weightedForecastCents = 0;
  const seenDealIds = new Set<string>();
  const groupedOpenByStage = new Map<string, { count: number; grossCents: number }>();

  for (const deal of deals) {
    requireNonEmpty(deal.id, 'id do deal');
    requireNonEmpty(deal.tenantId, 'tenantId do deal');
    requireNonEmpty(deal.stageId, 'stageId do deal');
    if (tenantId === null) tenantId = deal.tenantId;
    if (deal.tenantId !== tenantId) {
      throw new Error('Forecast inválido: deals de tenants diferentes na mesma projeção.');
    }
    if (seenDealIds.has(deal.id)) {
      throw new Error(`Forecast inválido: deal duplicado (${deal.id}).`);
    }
    seenDealIds.add(deal.id);
    if (!VALID_STATUSES.has(deal.status)) {
      throw new Error(`Forecast inválido: status desconhecido (${String(deal.status)}).`);
    }
    if (!Number.isInteger(deal.valueCents) || deal.valueCents < 0) {
      throw new Error(
        `Forecast inválido: valueCents deve ser inteiro >= 0 no deal ${deal.id}.`,
      );
    }
    if (deal.status === 'WON') {
      closedWonCents += deal.valueCents;
      continue;
    }
    if (deal.status === 'LOST') {
      continue;
    }
    totalOpenDeals += 1;
    grossPipelineCents += deal.valueCents;
    const entry = groupedOpenByStage.get(deal.stageId) ?? { count: 0, grossCents: 0 };
    entry.count += 1;
    entry.grossCents += deal.valueCents;
    groupedOpenByStage.set(deal.stageId, entry);
  }

  const breakdowns: StageForecastBreakdown[] = [];
  for (const [stageId, group] of groupedOpenByStage.entries()) {
    const stageConfig = stageMap.get(stageId) ?? {
      tenantId: tenantId ?? '',
      stageId,
      defaultProbability: 0.25,
      historicalEnteredCount: 0,
      historicalWonCount: 0,
    };
    const effectiveConversionProbability = computeEffectiveStageProbability(stageConfig);
    const weightedValueCents = Math.round(group.grossCents * effectiveConversionProbability);
    weightedForecastCents += weightedValueCents;
    breakdowns.push({
      stageId,
      openDealsCount: group.count,
      grossValueCents: group.grossCents,
      effectiveConversionProbability,
      weightedValueCents,
    });
  }

  return {
    tenantId,
    totalOpenDeals,
    grossPipelineCents,
    weightedForecastCents,
    closedWonCents,
    projectedTotalRevenueCents: closedWonCents + weightedForecastCents,
    stages: breakdowns,
  };
}

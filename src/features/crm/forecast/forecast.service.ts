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

function cleanCopyId(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function requireNonEmpty(value: unknown, field: string): string {
  const cleaned = typeof value === 'string' ? cleanCopyId(value) : '';
  if (cleaned === '') {
    throw new Error(`Forecast inválido: ${field} é obrigatório.`);
  }
  return cleaned;
}

function normalizeStage(stage: StageHistoricalConversion): StageHistoricalConversion {
  return {
    ...stage,
    tenantId: requireNonEmpty(stage.tenantId, 'tenantId da etapa'),
    stageId: requireNonEmpty(stage.stageId, 'stageId'),
  };
}

function validateStage(stage: StageHistoricalConversion): void {
  requireNonEmpty(stage.tenantId, 'tenantId da etapa');
  requireNonEmpty(stage.stageId, 'stageId');
  if (
    !Number.isFinite(stage.defaultProbability) ||
    stage.defaultProbability < 0 ||
    stage.defaultProbability > 1
  ) {
    throw new Error(
      `Forecast inválido: defaultProbability fora de 0..1 na etapa ${stage.stageId}.`,
    );
  }
  for (const [field, value] of [
    ['historicalEnteredCount', stage.historicalEnteredCount],
    ['historicalWonCount', stage.historicalWonCount],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(
        `Forecast inválido: ${field} deve ser inteiro seguro >= 0 na etapa ${stage.stageId}.`,
      );
    }
  }
  if (stage.historicalWonCount > stage.historicalEnteredCount) {
    throw new Error(
      `Forecast inválido: historicalWonCount maior que historicalEnteredCount na etapa ${stage.stageId}.`,
    );
  }
}

export function computeEffectiveStageProbability(input: StageHistoricalConversion): number {
  const stage = normalizeStage(input);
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

  for (const inputStage of stages) {
    const stage = normalizeStage(inputStage);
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

  for (const inputDeal of deals) {
    const deal = {
      ...inputDeal,
      id: requireNonEmpty(inputDeal.id, 'id do deal'),
      tenantId: requireNonEmpty(inputDeal.tenantId, 'tenantId do deal'),
      stageId: requireNonEmpty(inputDeal.stageId, 'stageId do deal'),
      status: (typeof inputDeal.status === 'string'
        ? cleanCopyId(inputDeal.status)
        : inputDeal.status) as ForecastDealInput['status'],
    };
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
    // Inteiro não seguro perde centavos na soma em silêncio (mesmo contrato
    // isSafeInteger do deals.service): receita projetada imprecisa é receita
    // fabricada, então rejeita em vez de arredondar.
    if (!Number.isSafeInteger(deal.valueCents) || deal.valueCents < 0) {
      throw new Error(
        `Forecast inválido: valueCents deve ser inteiro seguro >= 0 no deal ${deal.id}.`,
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
    const stageConfig = stageMap.get(stageId);
    if (!stageConfig) {
      // Etapa sem configuração não ganha probabilidade inventada (25%):
      // receita projetada com taxa fabricada é pior que erro explícito.
      throw new Error(`Forecast inválido: etapa sem configuração (${stageId}).`);
    }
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

  // Soma de inteiros seguros pode sair da faixa segura: total impreciso não
  // sai como receita projetada.
  const projectedTotalRevenueCents = closedWonCents + weightedForecastCents;
  if (
    !Number.isSafeInteger(grossPipelineCents) ||
    !Number.isSafeInteger(closedWonCents) ||
    !Number.isSafeInteger(projectedTotalRevenueCents)
  ) {
    throw new Error('Forecast inválido: total em centavos excede o inteiro seguro.');
  }

  return {
    tenantId,
    totalOpenDeals,
    grossPipelineCents,
    weightedForecastCents,
    closedWonCents,
    projectedTotalRevenueCents,
    stages: breakdowns,
  };
}

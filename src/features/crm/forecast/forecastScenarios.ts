import {
  calculateWeightedForecast,
  type ForecastDealInput,
  type StageHistoricalConversion,
  type WeightedForecastSummary,
} from './forecast.service.js';
import { computeGoalAttainment, type GoalAttainment } from './forecastGoal.js';

/**
 * Agente 46 · Sofia — N19 Forecast com cenários (Squad 40).
 *
 * Complementa `forecast.service.ts` (forecast ponderado único) e
 * `forecastGoal.ts` (projeção × meta) com os três cenários pedidos no item
 * N19 — pessimista, provável e otimista — e a cobertura de pipeline.
 *
 * Modelo (sem número inventado, §25):
 * - Provável = receita já ganha + forecast ponderado existente
 *   (`projectedTotalRevenueCents`), sem recalcular probabilidade.
 * - Cada deal aberto é tratado como variável de Bernoulli com a
 *   probabilidade efetiva da sua etapa: variância = p·(1−p)·valor².
 *   O desvio-padrão do pipeline é a raiz da soma das variâncias, sob a
 *   suposição explícita de independência entre deals.
 * - Pessimista = provável − 1 desvio-padrão; otimista = provável + 1
 *   desvio-padrão. Ambos limitados ao intervalo fisicamente possível
 *   [receita ganha, receita ganha + pipeline bruto]: cenário não promete
 *   menos do que já fechou nem mais do que existe no funil.
 * - Não é intervalo de confiança nem garantia: é a dispersão esperada do
 *   próprio modelo de probabilidades. Pipeline concentrado em poucos deals
 *   grandes tem desvio maior — e é isso que o gestor precisa enxergar.
 *
 * Cobertura de pipeline (quando há meta):
 * - `remainingGoalCents` = meta − receita já ganha (mínimo 0).
 * - `grossCoverageRatio` = pipeline bruto aberto / meta restante.
 * - `weightedCoverageRatio` = forecast ponderado / meta restante.
 * Sem meta, ou com a meta já coberta pelo ganho, as razões são null —
 * nunca Infinity disfarçado de número.
 */

export type ForecastScenarioKey = 'pessimistic' | 'probable' | 'optimistic';

export interface ForecastScenario {
  key: ForecastScenarioKey;
  /** Receita total projetada no cenário (ganho + pipeline do cenário). */
  projectedTotalRevenueCents: number;
  /** Cenário × meta (reusa computeGoalAttainment); NO_GOAL sem meta. */
  goal: GoalAttainment;
}

export type PipelineCoverageStatus = 'NO_GOAL' | 'GOAL_ALREADY_COVERED' | 'OPEN_GAP';

export interface PipelineCoverage {
  status: PipelineCoverageStatus;
  /** Meta − receita ganha (mínimo 0); null sem meta. */
  remainingGoalCents: number | null;
  /** Pipeline bruto aberto / meta restante; null sem meta ou sem gap. */
  grossCoverageRatio: number | null;
  /** Forecast ponderado / meta restante; null sem meta ou sem gap. */
  weightedCoverageRatio: number | null;
}

export interface ForecastScenariosReport {
  forecast: WeightedForecastSummary;
  /** Desvio-padrão do pipeline aberto, em centavos (independência entre deals). */
  pipelineStdDevCents: number;
  scenarios: Record<ForecastScenarioKey, ForecastScenario>;
  coverage: PipelineCoverage;
  /** Suposições do modelo, em pt-BR, para a tela não esconder o método. */
  assumptions: string[];
}

const ASSUMPTIONS: readonly string[] = [
  'Cenário provável é o forecast ponderado pela probabilidade efetiva de cada etapa.',
  'Pessimista e otimista ficam a um desvio-padrão do provável, supondo deals independentes.',
  'Nenhum cenário fica abaixo da receita já ganha nem acima dela somada ao pipeline bruto.',
  'Cenário é dispersão do modelo, não garantia de fechamento.',
];

function ratio(numerator: number, denominator: number): number {
  return Number((numerator / denominator).toFixed(4));
}

export function buildForecastScenariosReport(params: {
  deals: readonly ForecastDealInput[];
  stages: readonly StageHistoricalConversion[];
  goalCents?: number | null;
  elapsedFraction?: number | null;
}): ForecastScenariosReport {
  // Validação completa (tenant único, duplicados, valores seguros) é do
  // serviço existente: entrada inválida falha aqui do mesmo jeito.
  const forecast = calculateWeightedForecast(params.deals, params.stages);

  if (
    params.goalCents != null &&
    (!Number.isSafeInteger(params.goalCents) || params.goalCents <= 0)
  ) {
    throw new Error('Forecast inválido: goalCents deve ser inteiro seguro > 0 ou null.');
  }
  const goalCents = params.goalCents ?? null;

  const probabilityByStage = new Map(
    forecast.stages.map((stage) => [stage.stageId, stage.effectiveConversionProbability]),
  );

  // Math.hypot acumula a raiz da soma dos quadrados sem elevar valores
  // grandes ao quadrado (overflow silencioso viraria dispersão fabricada).
  const dispersionTerms: number[] = [];
  for (const deal of params.deals) {
    const status =
      typeof deal.status === 'string'
        ? deal.status
            .normalize('NFKC')
            .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
            .trim()
        : deal.status;
    if (status !== 'OPEN') continue;
    // Mesma limpeza de id do forecast.service (NFKC + zero-width + trim),
    // para a etapa casar com o breakdown já validado.
    const stageId = deal.stageId
      .normalize('NFKC')
      .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
      .trim();
    const probability = probabilityByStage.get(stageId);
    if (probability === undefined) {
      throw new Error(`Forecast inválido: etapa sem probabilidade (${deal.stageId}).`);
    }
    dispersionTerms.push(deal.valueCents * Math.sqrt(probability * (1 - probability)));
  }
  const stdDev = Math.hypot(...dispersionTerms);
  if (!Number.isFinite(stdDev)) {
    throw new Error('Forecast inválido: dispersão do pipeline excede o número seguro.');
  }
  const pipelineStdDevCents = Math.round(stdDev);

  const floorCents = forecast.closedWonCents;
  const ceilingCents = forecast.closedWonCents + forecast.grossPipelineCents;
  const probableCents = forecast.projectedTotalRevenueCents;
  const scenarioCents: Record<ForecastScenarioKey, number> = {
    pessimistic: Math.max(floorCents, probableCents - pipelineStdDevCents),
    probable: probableCents,
    optimistic: Math.min(ceilingCents, probableCents + pipelineStdDevCents),
  };

  const scenarios = Object.fromEntries(
    (Object.keys(scenarioCents) as ForecastScenarioKey[]).map((key) => [
      key,
      {
        key,
        projectedTotalRevenueCents: scenarioCents[key],
        goal: computeGoalAttainment({
          goalCents,
          projectedTotalRevenueCents: scenarioCents[key],
          elapsedFraction: params.elapsedFraction ?? null,
        }),
      } satisfies ForecastScenario,
    ]),
  ) as Record<ForecastScenarioKey, ForecastScenario>;

  let coverage: PipelineCoverage;
  if (goalCents === null) {
    coverage = {
      status: 'NO_GOAL',
      remainingGoalCents: null,
      grossCoverageRatio: null,
      weightedCoverageRatio: null,
    };
  } else {
    const remainingGoalCents = Math.max(0, goalCents - forecast.closedWonCents);
    coverage =
      remainingGoalCents === 0
        ? {
            status: 'GOAL_ALREADY_COVERED',
            remainingGoalCents,
            grossCoverageRatio: null,
            weightedCoverageRatio: null,
          }
        : {
            status: 'OPEN_GAP',
            remainingGoalCents,
            grossCoverageRatio: ratio(forecast.grossPipelineCents, remainingGoalCents),
            weightedCoverageRatio: ratio(forecast.weightedForecastCents, remainingGoalCents),
          };
  }

  return {
    forecast,
    pipelineStdDevCents,
    scenarios,
    coverage,
    assumptions: [...ASSUMPTIONS],
  };
}

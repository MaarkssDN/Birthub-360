import type { PeriodMonth } from './core';

// ─── Projeção Estatística por Cenário / Previsor (seção nova) ───────────────

/**
 * Um cenário da faixa de previsão — nunca um número novo calculado aqui, sempre uma soma de campos
 * que já existem em `ExecutiveOverview` (ver `application/predictiveForecast.ts`). `gapToGoal` segue
 * a mesma regra de "nunca negativo fabricado" de `ExecutiveOverview.gapForecast`/`gapCommit`.
 */
export interface ForecastScenario {
  label: string;
  amount: number;
  /** Meta − cenário, nunca negativo. `null` sem meta cadastrada. */
  gapToGoal: number | null;
}

export interface ForecastRange {
  conservative: ForecastScenario;
  likely: ForecastScenario;
  optimistic: ForecastScenario;
  currency: string;
}

export type TrendDirection = 'melhorando' | 'estavel' | 'piorando';

/**
 * Momentum do Win Rate ao longo dos últimos meses com amostra suficiente (`HistoricalTrendsReport`)
 * — não uma previsão de ML, apenas comparação explícita do último ponto contra a média dos
 * anteriores, com limiar documentado em `predictiveForecast.ts`.
 */
export interface TrendMomentum {
  direction: TrendDirection;
  latestWinRate: number;
  previousAverageWinRate: number;
  deltaPercentagePoints: number;
}

// ─── Forecast Snapshot / Backtest (rastreabilidade do motor de forecast) ────
//
// Gap encontrado em auditoria: `forecastEngine.ts` é 100% regras fixas, sem nenhum registro
// histórico do que foi previsto nem comparação previsto-vs-realizado. Este bloco formaliza um
// snapshot append-only (nunca sobrescrito) e o cálculo de erro real, sem introduzir nenhum
// modelo estatístico/ML — ver `application/forecastSnapshot.ts`/`application/forecastAccuracy.ts`.

/** Versão das regras do motor de forecast (`FORECAST_RULES_VERSION`, `application/forecastEngine.ts`) vigente no momento do snapshot. */
export type ForecastRulesVersion = string;

/**
 * Um registro append-only do forecast em um instante — "o que o motor previa para este período,
 * tirado neste momento, com esta versão de regras". Nunca é editado depois de criado; um novo
 * snapshot do mesmo período é sempre um registro novo (permite comparar como a previsão evoluiu
 * semana a semana até o período fechar).
 */
export interface ForecastSnapshotRecord {
  id: string;
  organizationId: string;
  /** Período (mês) que este snapshot está prevendo — YYYY-MM. Pode ser diferente do mês em que o snapshot foi tirado (snapshot de julho prevendo agosto, por exemplo). */
  period: PeriodMonth;
  /** Momento em que o snapshot foi tirado. */
  snapshotAt: string;
  rulesVersion: ForecastRulesVersion;
  /** Os 3 valores previstos no momento do snapshot — mesmos campos de `ExecutiveOverview`, nunca recalculados depois. */
  commitAmount: number;
  bestCaseAmount: number;
  forecastAmount: number;
  currency: string;
}

/**
 * Porta de persistência do snapshot semanal — implementação real depende de tabela nova em
 * `prisma/schema.prisma` (fora do escopo deste agente, ver handoff para o Agente 01). Até lá,
 * `infra/InMemoryForecastSnapshotStore.ts` prototipa a mesma interface para permitir testar a
 * lógica de cálculo de erro isoladamente.
 */
export interface ForecastSnapshotStore {
  save(record: ForecastSnapshotRecord): Promise<void>;
  findByPeriod(organizationId: string, period: PeriodMonth): Promise<ForecastSnapshotRecord[]>;
  findAll(organizationId: string): Promise<ForecastSnapshotRecord[]>;
}

/** Por que `ForecastAccuracyResult.available` é `false` — nunca um número fabricado nesses casos. */
export type ForecastAccuracyUnavailableReason =
  | 'periodo_nao_fechou'
  | 'sem_snapshot'
  | 'sem_realizado';

/**
 * Comparação previsto-vs-realizado de UM período — "erro histórico do forecast" (seção da
 * auditoria CPI). Só existe quando (1) o período de referência do snapshot já fechou, (2) existe
 * ao menos um snapshot daquele período, e (3) o valor realizado (fechado) do período é conhecido.
 */
export interface ForecastAccuracyResult {
  available: boolean;
  period: PeriodMonth;
  reason: ForecastAccuracyUnavailableReason | null;
  snapshotAt: string | null;
  rulesVersion: ForecastRulesVersion | null;
  predictedForecastAmount: number | null;
  realizedClosedAmount: number | null;
  /** previsto − realizado. Positivo = motor superestimou; negativo = motor subestimou. */
  errorAmount: number | null;
  /** |erro| / realizado, em %. `null` quando o realizado é 0 (nunca divide por zero). */
  errorPercent: number | null;
  direction: 'superestimou' | 'subestimou' | 'acertou' | null;
}

/**
 * Agregado do erro histórico do forecast ao longo de vários períodos já fechados — o número que
 * `healthScore.ts` usa no pilar "Confiabilidade de Forecast". `available: false` com amostra
 * insuficiente é uma resposta válida e esperada logo após a implementação (ainda não há snapshot
 * antigo o bastante para ter fechado) — nunca um erro inventado só para preencher o pilar.
 */
export interface ForecastAccuracySummary {
  available: boolean;
  reason: 'sem_historico_suficiente' | null;
  sampleSize: number;
  /** Média do erro percentual absoluto entre os períodos avaliáveis. `null` sem amostra. */
  meanAbsoluteErrorPercent: number | null;
  samples: ForecastAccuracyResult[];
}

// ─── Forecast auto-calibrado (previsto vs. realizado retroalimenta o próximo forecast) ─────
//
// `ForecastAccuracySummary` (acima) já mede o erro histórico; este bloco fecha o loop: usa esse
// erro para corrigir o Forecast Ponderado Explicável ATUAL, em vez de só reportar o erro passado
// passivamente. Nunca um segundo modelo estatístico — só um fator de correção (realizado/previsto
// médio dos meses encerrados) aplicado ao forecast já calculado por `forecastEngine.ts`.

export type ForecastCalibrationUnavailableReason = 'sem_historico_suficiente';

export type ForecastBiasDirection = 'superestimando' | 'subestimando' | 'neutro';

/**
 * Forecast bruto (`ExecutiveOverview.forecastAmount`) corrigido por um fator de calibração
 * derivado do erro histórico real (`ForecastAccuracySummary.samples`). `available: false` sem
 * amostra mínima de meses encerrados — o forecast bruto nunca é escondido, só não é "corrigido"
 * sem base estatística. Ver `application/forecastCalibration.ts` para a fórmula e o motivo do
 * clamp do fator.
 */
export interface ForecastCalibrationResult {
  available: boolean;
  reason: ForecastCalibrationUnavailableReason | null;
  sampleSize: number;
  minSampleSize: number;
  /** Média de (realizado / previsto) dos meses encerrados com snapshot, limitada a [minFactor, maxFactor] — 1.0 = sem viés detectado. `null` sem amostra mínima. */
  calibrationFactor: number | null;
  minFactor: number;
  maxFactor: number;
  biasDirection: ForecastBiasDirection | null;
  rawForecastAmount: number;
  /** `rawForecastAmount * calibrationFactor`. `null` sem `calibrationFactor` disponível. */
  calibratedForecastAmount: number | null;
  goalAmount: number | null;
  currency: string;
  /** Meta − calibrado, nunca negativo. `null` sem meta cadastrada ou sem calibração disponível. */
  calibratedGapToGoal: number | null;
}

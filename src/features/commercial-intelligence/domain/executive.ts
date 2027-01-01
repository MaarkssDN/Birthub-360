import type { CommercialGoalDTO, PeriodMonth } from './core';
import type {
  CoverageProtectionEntry,
  CoverageSnapshot,
  PreviousPeriodComparison,
} from './coverage';

export type ForecastConfidenceClassification = 'saudavel' | 'atencao' | 'critico';

/**
 * Forecast Confidence (seção 22) — NÃO é uma probabilidade inventada. Deriva de fatores
 * mensuráveis (completude dos campos que o forecast engine usa como sinal, cobertura de histórico
 * de etapa, tamanho da amostra de negócios abertos). Fórmula documentada em
 * `application/dataReadiness.ts` e `metricsDictionary.ts`. `score: null` quando não há negócio
 * aberto para avaliar — nunca um número fabricado.
 */
export interface ForecastConfidence {
  score: number | null;
  classification: ForecastConfidenceClassification | null;
  sampleSize: number;
  fieldCompletenessScore: number | null;
  stageHistoryCoverage: number | null;
  /** `true` quando o tamanho da amostra (negócios abertos) é pequeno o bastante para reduzir a confiança proporcionalmente (ver fórmula). */
  sampleSizePenaltyApplied: boolean;
}

export interface ExecutiveOverview {
  period: PeriodMonth;
  goal: CommercialGoalDTO | null;
  closedAmount: number;
  closedCount: number;
  /** `null` quando não há meta cadastrada — nunca 0 fabricado. */
  pctOfGoal: number | null;
  commitAmount: number;
  commitCount: number;
  bestCaseAmount: number;
  bestCaseCount: number;
  upsideAmount: number;
  upsideCount: number;
  /** Fechado + Commit + Best Case + Pipeline (ponderado pela probabilidade explicável). */
  forecastAmount: number;
  /** `null` sem meta cadastrada. */
  gapForecast: number | null;
  /** `null` sem meta cadastrada. Meta − (Fechado + Commit). */
  gapCommit: number | null;
  pipelineTotal: number;
  pipelineTotalCount: number;
  pipelineEligible: number;
  pipelineEligibleCount: number;
  coverageMonth: CoverageSnapshot;
  coverage30: CoverageSnapshot;
  coverage60: CoverageSnapshot;
  coverage90: CoverageSnapshot;
  /** "Proteção 90 dias" (seção 11) — sempre 4 entradas: mês do filtro, M+1, M+2, M+3, em meses de calendário. */
  coverageProtection: CoverageProtectionEntry[];
  /** `null` sem base histórica suficiente (mês anterior sem nenhum negócio avaliável). */
  previousPeriod: PreviousPeriodComparison | null;
  forecastConfidence: ForecastConfidence;
  /** `true` quando a organização não tem nenhum negócio no funil "Negócio" — a UI mostra o estado vazio em vez de zeros. */
  isEmpty: boolean;
  dataAsOf: string;
}

// ─── Pipeline criado (Fase 3) ───────────────────────────────────────────────

export interface PipelineCreationBreakdown {
  label: string;
  count: number;
  amount: number;
}

export interface PipelineCreation {
  period: PeriodMonth;
  count: number;
  amount: number;
  averageTicket: number | null;
  bySource: PipelineCreationBreakdown[];
  byOwner: PipelineCreationBreakdown[];
  /** Pipeline necessário (meta futura / win rate esperado) e cobertura de criação — seção 15. */
  pipelineNeeded: number | null;
  creationCoverage: number | null;
  // ─── Pipeline Creation Pace (seção 21) ──────────────────────────────────
  /** Dias úteis já decorridos no período até `now` (ou o total, se o período já terminou). */
  elapsedBusinessDays: number;
  totalBusinessDays: number;
  /** Quanto de `pipelineNeeded` já deveria ter sido criado até hoje, proporcional a dias úteis. `null` sem `pipelineNeeded`. */
  paceExpectedAmount: number | null;
  /** `amount` / `paceExpectedAmount` × 100. `null` sem `paceExpectedAmount` calculável. */
  pacePercent: number | null;
  /** `paceExpectedAmount` − `amount`. Positivo = atrás do ritmo; negativo = à frente. `null` sem `paceExpectedAmount`. */
  paceGapAmount: number | null;
  /**
   * Pipeline Carryover — negócios que JÁ estavam abertos no primeiro instante do mês (criados
   * antes dele e ainda não fechados naquele momento), em oposição ao Pipeline Criado (novos no
   * mês). Ver `carryover` no dicionário de métricas.
   */
  carryover: PipelineCarryover;
}

export interface PipelineCarryover {
  /** Abertos no início do mês (createdAt < início E (closedAt nulo OU closedAt ≥ início)). */
  count: number;
  amount: number;
  /** Subconjunto do carryover que continua aberto AGORA. */
  stillOpenCount: number;
  stillOpenAmount: number;
  /** Subconjunto do carryover fechado DENTRO do mês (ganho ou perdido). */
  closedInPeriodCount: number;
  wonInPeriodAmount: number;
  lostInPeriodAmount: number;
  /** Carryover / (Carryover + Pipeline Criado) em valor — quanto do pipeline do mês veio de meses anteriores. `null` sem pipeline. */
  shareOfPeriodPipeline: number | null;
}

// ─── Eficiência (Fase 4) ─────────────────────────────────────────────────────

export interface OpportunityCounts {
  open: number;
  createdInPeriod: number;
  won: number;
  lost: number;
  advanced: number;
  stalled: number;
  eligible: number;
  commit: number;
  bestCase: number;
  atRisk: number;
}

export interface AverageTicket {
  created: number | null;
  open: number | null;
  won: number | null;
  lost: number | null;
}

export interface SalesCycleStats {
  /** Em dias. `null` quando não há negócios fechados suficientes no período (nunca 0 fabricado). */
  meanDays: number | null;
  medianDays: number | null;
  sampleSize: number;
}

export interface PipelineVelocityStats {
  /**
   * (Oportunidades abertas × Win Rate × Ticket Médio dos negócios abertos) / Ciclo de Venda
   * (MEDIANA, dias) — quanto de receita o pipeline atual tende a gerar por dia, mesma disciplina
   * de nunca fabricar um KPI: `null` se qualquer uma das 4 entradas não estiver disponível
   * (nenhuma vira 0/1 implícito).
   */
  value: number | null;
  openOpportunities: number;
  winRatePct: number | null;
  averageOpenDealValue: number | null;
  /** Mediana (não média) de propósito — reduz a distorção de outliers, mesmo motivo documentado
   * em `salesCycle`/`sales_cycle` (metricsDictionary.ts). */
  salesCycleMedianDays: number | null;
}

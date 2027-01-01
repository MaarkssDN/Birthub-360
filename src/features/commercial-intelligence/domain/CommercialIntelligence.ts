/**
 * Tipos de domínio do módulo "Comercial Inteligente" (Revenue Command Center executivo).
 *
 * Este módulo NÃO substitui o CRM (`src/features/crm`, `crm360`) nem o Bitrix24 — ele é uma
 * camada de consolidação/cálculo/previsão sobre os mesmos dados (`Lead` com `funnel: 'Negocio'`,
 * `CrmPipeline`/`CrmPipelineStage`, `Activity`, `CommercialGoal`, `LeadStageHistory`). Todo número
 * aqui precisa ser reproduzível a partir de dado real — ver `metricsDictionary.ts` para a fórmula
 * e as regras de inclusão/exclusão de cada indicador (seção 39 do prompt de produto).
 *
 * DUPLICAÇÃO INTENCIONAL, NÃO DÍVIDA ESQUECIDA: as interfaces de "forma de resposta" deste arquivo
 * (Metas, Cockpit executivo, Pipeline criado, Eficiência, Aging, Perdas, Leading Indicators,
 * Alertas, Forecast explicável, Qualidade do CRM, Drill-down, Previsor/Momentum, Health Score,
 * Forecast Accuracy, Mentor) são redeclaradas de forma independente, campo a campo, em
 * `../commercialIntelligence.api.ts` (frontend), sem import compartilhado entre os dois lados. Uma
 * unificação via `src/shared/contracts/commercialIntelligence.contract.ts` foi tentada na Sprint 00
 * e revertida por quebrar o contrato de tipos consumido pelo frontend — decisão do dono do
 * repositório, registrada em
 * `.agents/handoffs/onda-8/18-para-04-duplicacao-commercial-intelligence-contract.md` (handoff
 * `18-para-04`, status "resolvido/rejeitado") e formalizada em `docs/ADR/ADR-003-Decisoes-
 * Estruturais-Onda-6-8.md` (seção D). Não tente unificar de novo sem reabrir essa decisão — ver o
 * handoff e o ADR para o raciocínio completo antes de repetir a tentativa.
 */

export type {
  PeriodMonth,
  CommercialIntelligenceFilter,
  GoalMetric,
  CommercialGoalDTO,
  FilterOptions,
} from './core';
export type {
  CoverageSnapshot,
  CoverageProtectionStatus,
  CoverageProtectionEntry,
  PreviousPeriodComparison,
} from './coverage';
export type {
  ForecastConfidenceClassification,
  ForecastConfidence,
  ExecutiveOverview,
  PipelineCreationBreakdown,
  PipelineCreation,
  PipelineCarryover,
  OpportunityCounts,
  AverageTicket,
  SalesCycleStats,
  PipelineVelocityStats,
} from './executive';
export type {
  FunnelStageConversion,
  PerformanceMetrics,
  FirstContactSlaStats,
  RevenueConcentrationClient,
  RevenueConcentrationStats,
} from './funnel';
export type {
  AgingBucket,
  StageAging,
  AgingReport,
  LossReasonBreakdown,
  LossAnalysis,
  LeadingIndicatorPoint,
  LeadingIndicatorsReport,
} from './aging-loss';
export type { AlertSeverity, ExecutiveAlert, ForecastTier, ForecastExplain } from './alerts';
export type {
  CrmQualityField,
  BitrixSyncFailure,
  BitrixSyncHealth,
  DataReadinessField,
  DataReadinessScore,
  CrmQualityIndex,
} from './quality';
export type { DealDrillDownRow, DealDrillDownResult, DealDrillDownQuery } from './drilldown';
export type {
  ForecastScenario,
  ForecastRange,
  TrendDirection,
  TrendMomentum,
  ForecastRulesVersion,
  ForecastSnapshotRecord,
  ForecastSnapshotStore,
  ForecastAccuracyUnavailableReason,
  ForecastAccuracyResult,
  ForecastAccuracySummary,
  ForecastCalibrationUnavailableReason,
  ForecastBiasDirection,
  ForecastCalibrationResult,
} from './forecast';
export type {
  HealthPillarKey,
  HealthPillarScore,
  HealthScoreResult,
  LossReasonAiUnavailableReason,
  LossReasonAiAnalysisResult,
  MentorRecommendationPriority,
  MentorRecommendation,
  MentorPlaybookResult,
  ExportFormat,
  ExportKpiRow,
} from './health-mentor';
export type {
  BottleneckSeverity,
  FunnelBottleneckStage,
  FunnelBottleneckReport,
  SellerBenchmarkMetric,
  SellerBenchmarkSuggestion,
  SellerBenchmarkRow,
  SellerBenchmarkTeamAverages,
  SellerBenchmarkReport,
} from './bottleneck-benchmark';
export type {
  ChannelAttributionBreakdown,
  ChannelAttributionReport,
  HiringScenarioUnavailableReason,
  HiringScenarioResult,
  HistoricalTrendPoint,
  HistoricalTrendsReport,
} from './attribution-hiring';
export type {
  MetricDefinition,
  DealRow,
  StageDefinition,
  StageHistoryEntryInput,
  TrackedLeadField,
  LeadFieldChangeRow,
  CommercialIntelligenceRepository,
} from './repository';
export type {
  LiveCallObjectionCategory,
  LiveCallInsight,
  LiveCallInsightsSummary,
} from './live-call';

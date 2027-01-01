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

/** Formato "YYYY-MM" usado em toda a granularidade mensal do módulo (metas, período do cockpit). */
export type PeriodMonth = string;

export interface CommercialIntelligenceFilter {
  /** Mês de referência ("YYYY-MM"). Todo cálculo "do mês" usa este período. */
  month: PeriodMonth;
  /** Filtra por responsável (Lead.owner) quando informado — mesma semântica usada no Kanban. */
  owner?: string;
  product?: string;
  source?: string;
  icp?: string;
  /** Filtra por empresa (Lead.company.tradeName || legalName) — mesmo padrão de valor-é-label dos demais filtros, sem id/label separado. */
  company?: string;
}

// ─── Metas ──────────────────────────────────────────────────────────────────

export type GoalMetric = 'NEW_MRR';

export interface CommercialGoalDTO {
  period: PeriodMonth;
  metric: GoalMetric;
  amount: number;
  currency: string;
  updatedAt: string;
  createdBy: string | null;
}

// ─── Cockpit executivo (Fase 2 + Fase 3) ───────────────────────────────────

export interface CoverageSnapshot {
  /** Múltiplo de cobertura (pipeline elegível / meta restante da janela). `null` quando não計算ável (meta zerada/ausente). */
  coverage: number | null;
  /** Cobertura mínima recomendada para a janela, derivada do Win Rate histórico real (1 / winRate) — `null` se ainda não há Win Rate calculável. */
  coverageRecommended: number | null;
  pipelineEligible: number;
  /** Meta restante da janela (meta proporcional menos o já fechado no período). Nunca negativa — meta batida vira 0. */
  remainingGoal: number;
}

export type CoverageProtectionStatus = 'saudavel' | 'atencao' | 'critico' | 'sem_dados';

/**
 * Uma linha da tabela "Proteção 90 dias" (seção 11 do prompt de produto) — mês atual + M+1 + M+2 +
 * M+3, sempre em MESES DE CALENDÁRIO reais (distinto das janelas móveis de 30/60/90 dias corridos
 * de `coverage30/60/90`, que continuam existindo separadamente).
 */
export interface CoverageProtectionEntry {
  period: PeriodMonth;
  /** Rótulo curto pt-BR, ex.: "AGO/2026". */
  label: string;
  /** `null` quando não há meta cadastrada para este mês futuro específico. */
  goalAmount: number | null;
  pipelineEligible: number;
  /** Meta restante do mês (meta − já fechado, só se aplica ao mês corrente; meses futuros usam a meta cheia). Nunca negativa. */
  remainingGoal: number | null;
  coverage: number | null;
  coverageRecommended: number | null;
  /**
   * `'sem_dados'` sem meta ou sem coverage calculável. Quando há Win Rate histórico, os limiares
   * saudável/atenção/crítico derivam de `coverageRecommended` (1 / Win Rate). Sem Win Rate
   * calculável ainda, cai no limiar-padrão documentado (3x saudável / 1,5x atenção) — política
   * inicial, não medição — ver `CommercialIntelligenceUseCases.classifyCoverageProtection`.
   */
  status: CoverageProtectionStatus;
}

/** Comparação com o mês anterior (seção 7/23) — só populada quando o período anterior tem negócios fechados avaliáveis. */
export interface PreviousPeriodComparison {
  period: PeriodMonth;
  closedAmount: number;
  closedCount: number;
  winRate: number | null;
}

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
  /** Moeda de reporte do overview (moeda da meta, ou BRL sem meta). Valores monetários só somam negócios nesta moeda. */
  reportingCurrency?: string;
  /** Negócios no escopo excluídos das somas por estarem em outra moeda (verdade de estado, nunca somados crus). */
  excludedByCurrencyCount?: number;
  /** Negócios abertos na moeda de reporte fora do período (expectedCloseAt fora do mês ou ausente), excluídos de Commit/BestCase/Forecast do mês. */
  openOutsidePeriodCount?: number;
  /** Valor bruto aberto na moeda de reporte com expectedCloseAt dentro do período (base do cenário otimista do mês). */
  openInPeriodAmount?: number;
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
  reportingCurrency?: string;
  excludedByCurrencyCount?: number;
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

export interface FunnelStageConversion {
  stageId: string;
  label: string;
  sortOrder: number;
  /** Snapshot atual (quantos negócios estão nesta etapa ou além, agora mesmo). Preservado por compatibilidade — ver `historicalReachedCount` para a versão baseada em movimentação real (seção 12). */
  count: number;
  amount: number;
  /** % em relação à etapa anterior do funil, baseado no SNAPSHOT atual. `null` na primeira etapa. */
  conversionFromPrevious: number | null;
  averageDaysInStage: number | null;
  /**
   * Quantos negócios (abertos, ganhos OU perdidos) REALMENTE chegaram a esta etapa ou além em
   * algum momento, segundo `LeadStageHistory` — não o snapshot de onde estão agora (seção 12:
   * "evitar inferir conversão apenas pelo snapshot atual do funil quando houver histórico
   * disponível"). Um negócio perdido na etapa 1 conta para a etapa 0 mas não para a etapa 1+;
   * um negócio ganho conta para todas as etapas que sua história registra ter passado.
   */
  historicalReachedCount: number;
  historicalReachedAmount: number;
  /** % em relação à etapa anterior, calculado sobre `historicalReachedCount`. `null` na primeira etapa. */
  historicalConversionFromPrevious: number | null;
}

export interface PerformanceMetrics {
  period: PeriodMonth;
  /** Ganhos / (Ganhos + Perdidos) no período, em %. `null` sem negócios fechados. */
  winRate: number | null;
  wonCount: number;
  lostCount: number;
  opportunities: OpportunityCounts;
  averageTicket: AverageTicket;
  salesCycle: SalesCycleStats;
  pipelineVelocity: PipelineVelocityStats;
  funnel: FunnelStageConversion[];
  /**
   * Data do registro mais antigo de `LeadStageHistory` da organização, ou `null` se não há
   * nenhum histórico ainda — quando `null`, `historicalReachedCount`/`historicalConversionFromPrevious`
   * do funil são pouco confiáveis (poucos ou nenhum negócio tem movimentação registrada) e a UI
   * deve avisar disso, mesmo natureza de `AgingReport.trackingSince`.
   */
  funnelHistoricalTrackingSince: string | null;
  firstContactSla: FirstContactSlaStats;
  revenueConcentration: RevenueConcentrationStats;
  /** Moeda das somas/tickets (meta do período ou BRL) — mesmo contrato do overview. */
  reportingCurrency?: string;
  /** Negócios fora das somas monetárias por moeda distinta (contagens os incluem). */
  excludedByCurrencyCount?: number;
}

// ─── SLA de primeiro contato ─────────────────────────────────────────────────

export interface FirstContactSlaStats {
  /** Horas entre `Lead.createdAt` e a primeira `Activity` concluída — `null` sem amostra. */
  meanHours: number | null;
  medianHours: number | null;
  /** Quantos leads criados no período JÁ tiveram alguma atividade concluída (denominador de `withinTargetPct`). */
  sampleSize: number;
  /** Quantos leads criados no período ainda não têm nenhum contato registrado — nunca contam como "0h", ficam de fora da amostra. */
  leadsWithoutContact: number;
  /** % da amostra (leads já contatados) cujo primeiro contato aconteceu dentro de `targetHours`. */
  withinTargetPct: number | null;
  targetHours: number;
}

// ─── Concentração de receita ─────────────────────────────────────────────────

export interface RevenueConcentrationClient {
  companyId: string | null;
  companyName: string | null;
  amount: number;
  /** % da receita total ganha no período que este cliente sozinho representa. */
  pct: number;
}

export interface RevenueConcentrationStats {
  /** Até 10 maiores clientes por receita ganha no período, ordenado desc. */
  topClients: RevenueConcentrationClient[];
  /** % da receita total ganha no período concentrada nos clientes de `topClients`. `null` sem receita no período. */
  top10Pct: number | null;
  totalWonAmount: number;
}

// ─── Aging (Fase 5) ──────────────────────────────────────────────────────────

export interface AgingBucket {
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  amount: number;
}

export interface StageAging {
  stageId: string;
  stageName: string;
  count: number;
  amountOverThreshold: number;
  averageDaysInStage: number | null;
  /** `'measured'` quando vem de LeadStageHistory real; `'estimated'` quando cai para o fallback (`updatedAt`) por falta de histórico; `'unknown'` quando nem isso existe. */
  dataQuality: 'measured' | 'estimated' | 'unknown';
}

export interface AgingReport {
  buckets: AgingBucket[];
  byStage: StageAging[];
  criticalThresholdDays: number;
  trackingSince: string | null;
  reportingCurrency?: string;
  excludedByCurrencyCount?: number;
}

// ─── Perdas (Fase 7) ─────────────────────────────────────────────────────────

export interface LossReasonBreakdown {
  reason: string;
  count: number;
  amount: number;
}

export interface LossAnalysis {
  period: PeriodMonth;
  totalCount: number;
  totalAmount: number;
  byReason: LossReasonBreakdown[];
  sampleObservations: Array<{
    leadId: string;
    title: string | null;
    reason: string;
    observation: string | null;
  }>;
  reportingCurrency?: string;
  excludedByCurrencyCount?: number;
}

// ─── Leading Indicators (Fase 5/6) ──────────────────────────────────────────

export interface LeadingIndicatorPoint {
  label: string;
  current: number;
  previousWeek: number;
  movingAverage4w: number;
  trend: 'up' | 'down' | 'flat';
  /** As 4 semanas usadas para calcular `movingAverage4w`, mais antiga → mais recente — habilita o sparkline na UI em vez de só a média. */
  weeklySeries: number[];
}

export interface LeadingIndicatorsReport {
  weekStart: string;
  weekEnd: string;
  indicators: LeadingIndicatorPoint[];
  trackingSince: string | null;
}

// ─── Alertas executivos (Fase 6) ────────────────────────────────────────────

/** `'positive'` (seção 19) é um alerta favorável derivado de métrica real (ex.: Forecast acima da meta) — nunca um texto de incentivo genérico. */
export type AlertSeverity = 'critical' | 'warning' | 'info' | 'positive';

export interface ExecutiveAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  description: string;
  metricValue: number | null;
}

// ─── Forecast ponderado explicável (Fase 6) ─────────────────────────────────

export type ForecastTier = 'Commit' | 'BestCase' | 'Pipeline' | 'Upside';

export interface ForecastExplain {
  leadId: string;
  title: string | null;
  companyName: string | null;
  owner: string | null;
  amount: number;
  stageProbability: number;
  weightedProbability: number;
  weightedValue: number;
  tier: ForecastTier;
  positiveFactors: string[];
  negativeFactors: string[];
  lastUpdatedAt: string;
}

// ─── Qualidade do CRM (Fase 7) ───────────────────────────────────────────────

export interface CrmQualityField {
  field: string;
  label: string;
  filled: number;
  total: number;
  /** % de preenchimento. `null` quando `total` é 0 (nada a avaliar, não é "ruim"). */
  completeness: number | null;
}

/**
 * Saúde da sincronização com o Bitrix24 (seção Qualidade do CRM) — mede quantos negócios abertos
 * do funil "Negócio" têm um vínculo real com o Bitrix (`Lead.bitrixLeadId`/`bitrixDealId`) e se a
 * última tentativa de sincronização teve sucesso. Não é sobre completude de campos comerciais (ver
 * `CrmQualityField` acima), é sobre a integração em si — um negócio pode estar 100% preenchido e
 * ainda assim nunca ter chegado ao Bitrix, ou ter chegado e falhado na última atualização.
 */
export interface BitrixSyncFailure {
  leadId: string;
  title: string | null;
  companyName: string | null;
  error: string | null;
  lastAttemptAt: string | null;
}

export interface BitrixSyncHealth {
  /** `true` quando a organização não tem nenhuma conexão Bitrix24 ativa — UI mostra CTA para conectar em vez de métricas zeradas. */
  connected: boolean;
  totalOpen: number;
  linked: number;
  notLinked: number;
  failed: number;
  /** `null` quando `totalOpen` é 0. Esta é a "cobertura da sincronização" da seção 28. */
  linkedRate: number | null;
  failures: BitrixSyncFailure[];
  /** Checkpoint da última importação bem-sucedida (`BitrixConnection.lastImportedAt`, a mais recente entre as conexões da organização). `null` sem nenhuma importação registrada ainda. */
  lastSyncAt: string | null;
  /** Registros sincronizados (status 'success' em `BitrixSyncLog`) nos últimos 30 dias — janela fixa documentada, não o período do filtro (atividade de sincronização é operacional, não comercial). */
  syncedCount30d: number;
  /** Registros com falha (status 'failed' em `BitrixSyncLog`) nos últimos 30 dias. */
  failedCount30d: number;
}

/** Campo da "Confiabilidade dos Dados" (seção 5) — mesma completude de `CrmQualityField`, mas com peso e classificação por impacto no Forecast. */
export interface DataReadinessField {
  field: string;
  label: string;
  filled: number;
  total: number;
  completeness: number | null;
  weight: number;
  forecastImpact: 'alto' | 'medio' | 'baixo';
  classification: 'saudavel' | 'atencao' | 'critico' | null;
}

/**
 * "Confiabilidade dos Dados" (seção 5) — score PONDERADO por impacto no forecast, distinto do
 * `overallScore` simples de `CrmQualityIndex` (média não-ponderada de completude bruta). Fórmula
 * documentada em `application/dataReadiness.ts` e `metricsDictionary.ts`.
 */
export interface DataReadinessScore {
  /** Média ponderada de completude por campo, em %. `null` sem nenhum campo avaliável. */
  overallScore: number | null;
  classification: 'saudavel' | 'atencao' | 'critico' | null;
  fields: DataReadinessField[];
}

export interface CrmQualityIndex {
  period: PeriodMonth;
  /** Média das completudes por campo, em %. `null` sem negócios abertos no funil. */
  overallScore: number | null;
  fields: CrmQualityField[];
  dataReadiness: DataReadinessScore;
  suspectedDuplicateGroups: number;
  evaluatedCount: number;
  bitrixSync: BitrixSyncHealth;
}

// ─── Drill-down (seção 29) ───────────────────────────────────────────────────

export interface DealDrillDownRow {
  id: string;
  title: string | null;
  companyName: string | null;
  amount: number;
  owner: string | null;
  stageName: string | null;
  probability: number | null;
  weightedProbability: number | null;
  tier: ForecastTier | null;
  agingDays: number;
  lastInteraction: string | null;
  nextAction: string | null;
  riskFactors: string[];
  expectedCloseAt: string | null;
  source: string | null;
  /** `true` quando o negócio tem `bitrixLeadId`/`bitrixDealId` — habilita a ação "Notificar no Bitrix" no drill-down. */
  bitrixLinked: boolean;
}

export interface DealDrillDownResult {
  total: number;
  rows: DealDrillDownRow[];
}

/** Filtros de drill-down aceitos por `GET /api/commercial-intelligence/deals`. */
export interface DealDrillDownQuery {
  month: PeriodMonth;
  owner?: string;
  tier?: ForecastTier;
  stageId?: string;
  agingCritical?: boolean;
  missingNextAction?: boolean;
  /** Restringe aos IDs informados (`Lead.id`) — usado por CTAs que já sabem exatamente qual negócio abrir (Centro de Decisão, recomendações do Mentor), em vez de reaproveitar um filtro amplo que poderia não incluir o negócio certo. */
  ids?: string[];
  limit?: number;
  offset?: number;
  /**
   * `'riskImpact'` ordena por valor em risco (`amount * (1 - probabilidade ponderada/100)`)
   * decrescente — base do Centro de Decisão. `undefined`/`'recent'` preserva a ordenação padrão
   * já existente (nunca muda o comportamento de quem já chama este endpoint sem o parâmetro).
   */
  sort?: 'recent' | 'riskImpact';
}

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

// ─── Health Score composto (pilares nomeados) ───────────────────────────────
//
// Gap encontrado em auditoria: existiam scores isolados (qualidade de CRM, forecast confidence...)
// mas nada que agregasse em pilares nomeados, como o CPI pede. `application/healthScore.ts` agrega
// métricas JÁ EXISTENTES (nunca recalcula do zero) em uma média simples e explicável por pilar.

export type HealthPillarKey =
  | 'pipeline'
  | 'conversao'
  | 'produtividade'
  | 'qualidadeCrm'
  | 'followUp'
  | 'confiabilidadeForecast';

export interface HealthPillarScore {
  pillar: HealthPillarKey;
  label: string;
  /** 0-100. `null` quando o pilar não tem dado suficiente — nunca um score fabricado. */
  score: number | null;
  classification: 'saudavel' | 'atencao' | 'critico' | null;
  /** Explicação em texto de qual fórmula/quais métricas alimentam este pilar — sempre populada, mesmo quando `score` é `null` (explica por que não há dado). */
  explanation: string;
  /** Nomes dos campos/relatórios de onde este pilar foi derivado — rastreabilidade, não a fórmula em si (essa está em `explanation`). */
  metricsUsed: string[];
  unavailableReason: string | null;
}

export interface HealthScoreResult {
  period: PeriodMonth;
  pillars: HealthPillarScore[];
  /** Média simples (não ponderada) dos pilares com `score` não-nulo. `null` se nenhum pilar tiver dado suficiente. */
  overallScore: number | null;
  generatedAt: string;
  /** Resumo reativo de insights de chamadas ao vivo quando disponíveis (Onda 15). */
  liveInsightsSummary?: LiveCallInsightsSummary | null;
}

// ─── Motivo real de perda via IA sobre transcrição real (item 21 — não o campo manual) ──────
//
// `LossAnalysis`/`lossTaxonomy.ts` (acima) classificam o campo MANUAL `Lead.lossReason` — texto
// preenchido às pressas no CRM, não necessariamente o motivo real. Este bloco vai à fonte primária
// (transcrição real de chamada, `VoiceCallLog.transcript`) e usa IA para inferir o motivo REAL,
// citando um trecho literal como evidência — nunca aceita a inferência do modelo sem mostrar de
// onde veio. Só roda sob demanda (POST, custo de IA), nunca automaticamente para todo negócio
// perdido.

export type LossReasonAiUnavailableReason = 'sem_transcricao' | 'negocio_nao_encontrado';

export interface LossReasonAiAnalysisResult {
  leadId: string;
  available: boolean;
  reason: LossReasonAiUnavailableReason | null;
  /** Texto bruto do campo manual `Lead.lossReason`, tal como preenchido no CRM. */
  declaredReasonRaw: string | null;
  /** Bucket da taxonomia fixa (`LOSS_REASON_TAXONOMY`) obtido do campo manual via `classifyLossReason` — mesmo cálculo determinístico já usado em `LossAnalysis`. */
  declaredBucket: string;
  /** Bucket da mesma taxonomia fixa, inferido da transcrição real. `null` sem transcrição disponível. */
  inferredBucket: string | null;
  /** Trecho LITERAL da transcrição que embasa o motivo inferido — nunca a IA "decidindo sem mostrar o porquê". `null` no fallback determinístico (sem citação, só o bucket). */
  evidenceQuote: string | null;
  /** `true` quando o motivo inferido da transcrição diverge do declarado manualmente — o sinal que este recurso existe para detectar. */
  mismatch: boolean;
  confidence: 'alta' | 'media' | 'baixa' | null;
  /** `'ai'` quando o modelo classificou a partir da transcrição; `'fallback'` quando a IA falhou e a mesma heurística determinística de palavra-chave de `lossTaxonomy.ts` foi aplicada ao texto da transcrição — a UI precisa rotular a origem, nunca apresentar fallback como se fosse leitura da IA. */
  source: 'ai' | 'fallback' | null;
  generatedAt: string;
}

// ─── Mentor Comercial por IA (playbook de recomendações) ────────────────────

export type MentorRecommendationPriority = 'alta' | 'media' | 'baixa';

export interface MentorRecommendation {
  priority: MentorRecommendationPriority;
  title: string;
  rationale: string;
  suggestedAction: string;
  /** IDs de `Lead` relacionados (quando aplicável) — habilita drill-down direto na UI. */
  relatedDealIds: string[];
}

export interface MentorPlaybookResult {
  recommendations: MentorRecommendation[];
  /** `'ai'` quando gerado pelo modelo; `'fallback'` quando a IA falhou/retornou algo não
   * parseável e as recomendações foram derivadas deterministicamente de `alerts`/negócios em
   * risco — a UI precisa rotular a origem, nunca apresentar fallback como se fosse IA. */
  source: 'ai' | 'fallback';
  generatedAt: string;
}

// ─── Exportações (HTML/CSV/JSON/Relatório Executivo) ────────────────────────
//
// "Proteção de Receita M/M+1/M+2/M+3" foi avaliada nesta integração e descartada como tipo próprio
// — já existe em `ExecutiveOverview.coverageProtection` (`CoverageProtectionEntry`, "Proteção 90
// dias"), mesmo conceito (coverage por mês-calendário M..M+3 derivado de `coverageRecommended`).
// Decisão do dono do repositório: manter só a versão já em produção, não duplicar com um segundo
// threshold de "atenção" (a versão descartada usava 70% do recomendado; a mantida usa 60%).

export type ExportFormat = 'csv' | 'json' | 'html';

/** Uma linha do export tabular (CSV/HTML) — um indicador por linha: bloco, indicador, valor, unidade. */
export interface ExportKpiRow {
  block: string;
  indicator: string;
  value: string;
  unit: string;
}

// ─── Opções de filtro reais (seção 18) ───────────────────────────────────────

/**
 * Valores REAIS já usados pelos negócios do funil "Negócio" da organização — alimenta os
 * seletores de vendedor/produto/origem/ICP em vez de campos de texto livre. Nunca inclui um valor
 * que não exista em pelo menos um negócio real.
 */
export interface FilterOptions {
  owners: string[];
  products: string[];
  sources: string[];
  icps: string[];
  companies: string[];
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

// ─── Detecção automática de gargalo de funil (comparação relativa entre etapas) ────────────
//
// Distinto de `StageAging`/`AgingReport` (que mede quanto do pipeline está acima de um limiar FIXO
// de dias): aqui cada etapa é comparada contra a duração "normal" das DEMAIS etapas do mesmo
// pipeline — o sistema aponta ativamente qual etapa está anormalmente lenta, não só lista aging.
// Mesma fonte de duração (`buildStageDurationStats`, `LeadStageHistory`), nenhum cálculo de duração
// novo introduzido aqui.

export type BottleneckSeverity = 'critico' | 'atencao' | 'normal' | 'sem_dados';

export interface FunnelBottleneckStage {
  stageId: string;
  stageName: string;
  sortOrder: number;
  /** Duração média (dias) de passagens JÁ CONCLUÍDAS por esta etapa. `null` sem nenhuma amostra. */
  averageDaysInStage: number | null;
  /** Quantas passagens concluídas alimentam `averageDaysInStage`. */
  sampleSize: number;
  /** Mediana da duração média das OUTRAS etapas com amostra suficiente — a régua de "normal" desta etapa. `null` sem ao menos 2 outras etapas comparáveis. */
  normalBaselineDays: number | null;
  /** `averageDaysInStage / normalBaselineDays`. `null` sem os dois lados calculáveis ou sem amostra própria suficiente. */
  multiplier: number | null;
  severity: BottleneckSeverity;
  /** Negócios ABERTOS agora, parados nesta etapa. */
  openCount: number;
  openAmount: number;
}

export interface FunnelBottleneckReport {
  stages: FunnelBottleneckStage[];
  criticalMultiplier: number;
  warningMultiplier: number;
  minSampleSizeForBaseline: number;
  trackingSince: string | null;
  reportingCurrency?: string;
  excludedByCurrencyCount?: number;
}

// ─── Benchmark de vendedor (performance individual vs. time e vs. top performer) ───────────
//
// `PerformanceMetrics` (Fase 4) já calcula Win Rate/Ciclo/Ticket para UM recorte (filtro
// `owner` opcional). Este relatório calcula os mesmos 3 indicadores para TODOS os vendedores de
// uma vez (ignora `filter.owner` de propósito — comparação entre vendedores não faz sentido já
// pré-filtrada a um único vendedor) e adiciona a comparação time/top performer + uma sugestão
// específica, não um texto de incentivo genérico.

export type SellerBenchmarkMetric = 'winRate' | 'salesCycleMedianDays' | 'averageTicketWon';

export interface SellerBenchmarkSuggestion {
  metric: SellerBenchmarkMetric;
  label: string;
  sellerValue: number;
  teamAverage: number;
  topPerformerValue: number;
  /** Texto pronto para exibição, gerado deterministicamente dos 3 valores acima — nunca por IA. */
  text: string;
}

export interface SellerBenchmarkRow {
  owner: string;
  /** Ganhos / (Ganhos + Perdidos) no período, em %. `null` sem negócios fechados. */
  winRate: number | null;
  wonCount: number;
  lostCount: number;
  averageTicketWon: number | null;
  salesCycleMedianDays: number | null;
  openCount: number;
  openAmount: number;
  /** `true` só quando `wonCount + lostCount >= minDealsForRanking` E este vendedor tem o maior Win Rate do time no período. */
  isTopPerformer: boolean;
  /** `null` quando a amostra do vendedor (`wonCount + lostCount`) é menor que `minDealsForRanking` — sem comparação confiável ainda. */
  suggestion: SellerBenchmarkSuggestion | null;
}

export interface SellerBenchmarkTeamAverages {
  winRate: number | null;
  salesCycleMedianDays: number | null;
  averageTicketWon: number | null;
}

export interface SellerBenchmarkReport {
  period: PeriodMonth;
  minDealsForRanking: number;
  sellers: SellerBenchmarkRow[];
  teamAverages: SellerBenchmarkTeamAverages;
  topPerformerOwner: string | null;
  /** Moeda das somas/ticket (meta do período ou BRL) — mesmo contrato do overview executivo. */
  reportingCurrency?: string;
  /** Negócios fora das somas monetárias por moeda distinta (contagens/win rate os incluem). */
  excludedByCurrencyCount?: number;
}

// ─── Atribuição de receita por canal/origem — TOQUE ÚNICO (item 25, versão reduzida) ────────
//
// O item 25 pede atribuição MULTI-TOQUE ("de qual canal/campanha realmente veio o fechamento, não
// só o primeiro toque"). Isso exige um modelo de touchpoint/campanha que NÃO existe hoje em
// `prisma/schema.prisma` (só `Lead.source`/`Lead.channel`, strings de toque ÚNICO, sem histórico de
// touchpoints) — ver handoff `.agents/handoffs/analytics-suite/25-para-01-schema-atribuicao-
// multicanal.md`, registrado como bloqueado por falta de dono de schema para revisar a migration.
// Este bloco é a versão HONESTA e possível com o dado real que já existe: atribuição de toque
// único por canal e por origem — nunca apresentada como multi-touque. `mismatchTouchpointsCount`
// deliberadamente NÃO existe aqui (não fabricamos um dado de multi-touch que não temos).

export interface ChannelAttributionBreakdown {
  /** Valor de `Lead.channel` ou `Lead.source`, conforme a dimensão do relatório. `'Não informado'` quando o campo está vazio — nunca omitido nem virando 0 silencioso. */
  label: string;
  wonCount: number;
  wonAmount: number;
  /** % da receita total ganha do período atribuída a este canal/origem. `null` sem receita ganha no período. */
  pctOfWonAmount: number | null;
  averageTicket: number | null;
}

export interface ChannelAttributionReport {
  period: PeriodMonth;
  /** Sempre `'toque_unico'` — rótulo explícito para a UI nunca apresentar isto como multi-touch. */
  model: 'toque_unico';
  totalWonAmount: number;
  totalWonCount: number;
  byChannel: ChannelAttributionBreakdown[];
  bySource: ChannelAttributionBreakdown[];
  reportingCurrency?: string;
  excludedByCurrencyCount?: number;
}

// ─── Simulação de cenário (contratação de SDR/vendedor) ──────────────────────
//
// "Se eu contratar +N vendedores, qual o impacto em receita em 90 dias?" — baseado em dados REAIS
// de throughput (Pipeline Criado por vendedor, `PipelineCreation.byOwner`) e conversão (Win
// Rate/Sales Cycle de `PerformanceMetrics`), nunca um número de mercado genérico. Mesma disciplina
// do resto do módulo: sem amostra de throughput por vendedor, `available: false` — nunca um
// impacto fabricado.

export type HiringScenarioUnavailableReason =
  | 'numero_de_reps_invalido'
  | 'sem_dados_de_pipeline_por_vendedor';

export interface HiringScenarioResult {
  available: boolean;
  reason: HiringScenarioUnavailableReason | null;
  additionalReps: number;
  /** Janela fixa pedida pelo produto — impacto em receita "em 90 dias". */
  windowDays: number;
  /** Dias de onboarding em que um vendedor novo não gera pipeline ainda — política documentada, não medição. */
  rampUpDays: number;
  /** Pipeline Criado total do período / nº de vendedores que criaram pipeline no período — a taxa real usada na projeção. `null` sem nenhum vendedor com pipeline criado no período de referência. */
  avgPipelineAmountPerRepPerMonth: number | null;
  activeRepsInPeriod: number;
  /** Pipeline adicional projetado nos `windowDays`, já descontados os `rampUpDays` de onboarding. */
  incrementalPipelineAmount: number | null;
  winRatePct: number | null;
  salesCycleMedianDays: number | null;
  /** `true` quando o Ciclo de Venda mediano é maior que os dias produtivos restantes na janela — a receita adicional provavelmente só materializa DEPOIS dos 90 dias, não dentro deles. */
  cycleExceedsWindow: boolean;
  /** Pipeline adicional × Win Rate — expectativa estatística, não uma certeza (mesmo espírito do cenário "Provável" do Previsor). `null` sem Win Rate calculável. */
  estimatedIncrementalRevenue: number | null;
  currency: string;
}

// ─── Tendências históricas (seção 23) ────────────────────────────────────────

export interface HistoricalTrendPoint {
  period: PeriodMonth;
  label: string;
  winRate: number | null;
  salesCycleMeanDays: number | null;
  averageTicketWon: number | null;
  pipelineCreatedAmount: number | null;
  /** Quantidade de negócios fechados no mês — usada para decidir se `winRate`/`salesCycleMeanDays` têm amostra suficiente para serem exibidos com confiança. */
  closedSampleSize: number;
}

/**
 * Últimos 6 meses (mês do filtro + 5 anteriores) de Win Rate, Sales Cycle, Ticket Médio (ganho) e
 * Pipeline Criado — seção 23. Cada ponto é `null` nos campos sem amostra suficiente daquele mês,
 * nunca um valor interpolado ou fabricado.
 */
export interface HistoricalTrendsReport {
  points: HistoricalTrendPoint[];
}

// ─── Dicionário de métricas (seção 39) ──────────────────────────────────────

export interface MetricDefinition {
  key: string;
  name: string;
  description: string;
  formula: string;
  source: string;
  period: string;
  inclusionRules: string;
  exclusionRules: string;
}

// ─── Repositório ─────────────────────────────────────────────────────────────

/** Linha crua de negócio (funil "Negócio") usada pelos vários cálculos da camada de aplicação. */
export interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  /** `Lead.currency` (ISO 4217). Opcional por compatibilidade com fixtures legadas; ausente/null = BRL. Nunca somar moedas distintas sem conversão — ver executiveOverviewReport. */
  currency?: string | null;
  owner: string | null;
  source: string | null;
  /** `Lead.channel` — canal de toque único (ex.: WhatsApp, Site, Indicação). Distinto de `source` (origem/campanha mais específica). Usado pela Atribuição de Receita (item 25, toque único — ver `channelAttributionReport.ts`). */
  channel: string | null;
  companyId: string | null;
  companyName: string | null;
  companyCnpj: string | null;
  contactId: string | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  expectedCloseAt: Date | null;
  lastInteraction: Date | null;
  nextAction: Date | null;
  lossReason: string | null;
  lossObservation: string | null;
  status: string;
  bitrixLeadId: string | null;
  bitrixDealId: string | null;
  /** 'pending' | 'syncing' | 'synced' | 'failed' | null (nunca tentado) — ver comentário em Lead.bitrixSyncStatus no schema. */
  bitrixSyncStatus: string | null;
  bitrixSyncError: string | null;
  bitrixSyncedAt: Date | null;
  pipelineId: string | null;
  pipelineStageId: string | null;
  stageName: string | null;
  stageSortOrder: number | null;
  stageProbability: number | null;
  stageIsWon: boolean;
  stageIsLost: boolean;
  productSkus: string[];
  icp: string | null;
}

export interface StageDefinition {
  id: string;
  name: string;
  code: string;
  sortOrder: number;
  probability: number;
  isWon: boolean;
  isLost: boolean;
}

export interface StageHistoryEntryInput {
  organizationId: string;
  leadId: string;
  pipelineId: string | null;
  stageId: string | null;
  stageName: string;
  probability: number | null;
  isWon: boolean;
  isLost: boolean;
}

// ─── Histórico de mudança de campo (LeadFieldChange) ────────────────────────

export type TrackedLeadField = 'expectedCloseAt' | 'owner';

export interface LeadFieldChangeRow {
  leadId: string;
  field: TrackedLeadField;
  /** Serializado como texto (ISO 8601 para datas; id/nome para owner). `null` = vazio. */
  previousValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  source: string;
  changedAt: Date;
}

// Tipos de CLOSEDATE Intelligence e Jornada (handoffs/reentradas/sem interação/transições) moram
// em `domain/JourneyIntelligence.ts` — extraídos para manter este arquivo abaixo do limite de
// hotspot (docs/architecture/HOTSPOT_EXCEPTIONS.md); importam `ForecastTier`/`PeriodMonth`/
// `ForecastRulesVersion` daqui, e este arquivo não depende deles (sem ciclo).

export interface CommercialIntelligenceRepository {
  /** Todos os negócios (funil "Negócio", não excluídos) da organização — usado como base de quase todo cálculo do módulo. */
  findDeals(organizationId: string): Promise<DealRow[]>;
  findDealPipelineStages(organizationId: string): Promise<StageDefinition[]>;
  /** Reuniões concluídas (`Activity`) no intervalo — usado por Leading Indicators. */
  countCompletedMeetings(organizationId: string, from: Date, to: Date): Promise<number>;
  /** Contagem de eventos de timeline por tipo/intervalo — usado por "oportunidades qualificadas" (conversão Lead→Negócio). */
  countTimelineEventsByType(
    organizationId: string,
    type: string,
    from: Date,
    to: Date,
  ): Promise<number>;
  /**
   * Datas das reuniões concluídas no intervalo (Onda 43) — usado por Leading Indicators pra
   * buscar uma vez só (janela cheia das 4 semanas + semana atual/anterior) e filtrar em memória
   * pelas 6 janelas que `buildPoint` precisa, em vez de 6 chamadas a `countCompletedMeetings`
   * (uma por janela) toda vez que o relatório é gerado.
   */
  findCompletedMeetingDates(organizationId: string, from: Date, to: Date): Promise<Date[]>;
  /** Datas dos eventos de timeline por tipo no intervalo — mesmo motivo de `findCompletedMeetingDates`, pra "oportunidades qualificadas". */
  findTimelineEventDatesByType(
    organizationId: string,
    type: string,
    from: Date,
    to: Date,
  ): Promise<Date[]>;
  /** Histórico de etapa de um conjunto de leads (para aging por etapa e sales cycle). */
  findStageHistory(
    organizationId: string,
    leadIds?: string[],
  ): Promise<
    Array<{
      leadId: string;
      stageId: string | null;
      stageName: string;
      enteredAt: Date;
      exitedAt: Date | null;
      /** Flags terminais desnormalizadas no momento da transição (ver schema) — usadas pelas Reentradas da Jornada. Opcionais para compatibilidade com repositórios/fakes que não as expõem. */
      isWon?: boolean;
      isLost?: boolean;
    }>
  >;
  /**
   * Histórico de mudança de campo (`LeadFieldChange`) da organização, opcionalmente restrito a um
   * campo — base da CLOSEDATE Intelligence (`expectedCloseAt`) e dos Handoffs (`owner`). Ordenado
   * por `changedAt` ascendente.
   */
  findFieldChanges(organizationId: string, field?: TrackedLeadField): Promise<LeadFieldChangeRow[]>;
  /**
   * Data da primeira `Activity` CONCLUÍDA de cada lead em `leadIds` — base do SLA de primeiro
   * contato (tempo entre `Lead.createdAt` e o primeiro contato real registrado). Um lead ausente
   * do Map nunca teve nenhuma atividade concluída — "sem contato ainda", não fabricado como 0h.
   */
  findFirstCompletedActivityDates(
    organizationId: string,
    leadIds: string[],
  ): Promise<Map<string, Date>>;
  /** Grupos de negócios abertos (funil Negócio) que compartilham a mesma empresa — heurística de duplicidade suspeita (seção 27), não determinística de identidade. */
  countDuplicateCompanyGroupsAmongOpenDeals(organizationId: string): Promise<number>;
  /** `true` quando a organização tem ao menos uma conexão Bitrix24 ativa — usado por `bitrixSync` para distinguir "0 vinculado porque não tem Bitrix" de "0 vinculado apesar de ter Bitrix". */
  hasBitrixConnection(organizationId: string): Promise<boolean>;
  /** Checkpoint de sincronização + contagem de sucesso/falha em `BitrixSyncLog` desde `since` — seção 28. */
  getBitrixSyncActivity(
    organizationId: string,
    since: Date,
  ): Promise<{ lastSyncAt: Date | null; syncedCount: number; failedCount: number }>;
  /** Valores reais distintos de vendedor/produto/origem/ICP entre os negócios do funil "Negócio" — seção 18. */
  getFilterOptions(organizationId: string): Promise<FilterOptions>;

  getGoal(
    organizationId: string,
    period: PeriodMonth,
    metric: GoalMetric,
  ): Promise<CommercialGoalDTO | null>;
  /**
   * Mesma leitura de `getGoal`, mas para vários períodos numa única consulta — usada por
   * `buildExecutiveOverview` (Proteção 90 dias, seção 11) para não fazer 4 chamadas sequenciais
   * de `getGoal` num loop (N+1: auditoria completa de listagem/dashboards, onda 42). Só os
   * períodos com meta cadastrada aparecem no Map retornado.
   */
  getGoals(
    organizationId: string,
    periods: PeriodMonth[],
    metric: GoalMetric,
  ): Promise<Map<PeriodMonth, CommercialGoalDTO>>;
  upsertGoal(
    organizationId: string,
    period: PeriodMonth,
    metric: GoalMetric,
    amount: number,
    currency: string,
    createdBy: string,
  ): Promise<CommercialGoalDTO>;
}

// ─── Live Call Insights & Objeções em Tempo Real (Onda 15) ─────────────────────

export type LiveCallObjectionCategory =
  | 'preco_ou_orcamento'
  | 'concorrente'
  | 'timing_ou_prioridade'
  | 'autoridade_decisor'
  | 'produto_fit'
  | 'indecisao'
  | 'contrato_ou_juridico'
  | 'outros'
  | string;

export interface LiveCallInsight {
  callId: string;
  dealId: string;
  timestamp: string | Date;
  objectionCategory?: LiveCallObjectionCategory | null;
  suggestedRebuttal?: string | null;
  sentimentScore: number;
  organizationId?: string;
  confidence?: number;
  competitorMentioned?: string | null;
  keyPhrases?: string[];
  transcriptSnippet?: string | null;
}

export interface LiveCallInsightsSummary {
  totalCalls: number;
  averageSentimentScore: number | null;
  activeObjectionsCount: number;
  topObjections: { category: string; count: number }[];
  detectedCompetitors: string[];
}

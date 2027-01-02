/**
 * Tipos do relatório geral pós-conexão (N10): o primeiro diagnóstico que o
 * cliente vê minutos após conectar o CRM e concluir a primeira sincronização.
 *
 * Regra de ouro (frente 03, §6): ausência de dado aparece como ausência
 * (`null` + motivo), nunca como zero, média ou estimativa silenciosa.
 * Nenhum tipo aqui carrega PII: só contagens, valores agregados, rótulos de
 * etapa/fonte e IDs externos para drill-down.
 */
import type { CrmPipelineStage, CrmRecord } from '../types.js';

export type StageOutcome = 'open' | 'won' | 'lost';

/** Estado de uma seção: `empty` (sincronizou, zero registros) é diferente de
 * `unavailable` (não dá para calcular — campo/meta/sync ausente). */
export type SectionState = 'ok' | 'empty' | 'unavailable';

export interface Section<T> {
  state: SectionState;
  /** Motivo legível quando `state !== 'ok'`; `null` quando ok. */
  reason: string | null;
  data: T | null;
}

export interface SyncMetadata {
  /** ISO da última sincronização concluída com sucesso; `null`/ausente = nunca sincronizou. */
  lastSuccessfulSyncAt?: string | null;
  /** Intervalo esperado entre syncs (minutos) — base do limiar de `stale`. */
  syncIntervalMinutes?: number;
  /** Sync parcial/com erro: relatório usa o último watermark íntegro e declara. */
  partial?: boolean;
  recordsRead?: number;
  errors?: number;
}

export interface GoalInput {
  amount: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
}

/** Recorte estrutural do relatório de mapeamento (#1511) reusado sem duplicar
 * a classificação de etapas: quando presente, o `outcome` de cada etapa vem
 * dele; sem ele, cai para a heurística de nome declarada em `notes`. */
export interface MappingReportLike {
  stages: Array<{ stageId: string; outcome: StageOutcome }>;
  totalReported?: number | null;
}

/** Chaves semânticas esperadas em `CrmRecord.customFields` (já traduzidas pelo
 * mapeamento da frente 02 — nunca o código nativo do provedor). */
export interface SemanticFieldKeys {
  value: string[];
  currency: string[];
  probability: string[];
  expectedCloseAt: string[];
  closedAt: string[];
  lastActivityAt: string[];
  nextActivityAt: string[];
  lossReason: string[];
  stageEnteredAt: string[];
}

export const DEFAULT_FIELD_KEYS: SemanticFieldKeys = {
  value: ['valor', 'value', 'amount', 'opportunityValue'],
  currency: ['moeda', 'currency'],
  probability: ['probabilidade', 'probability'],
  expectedCloseAt: ['fechamentoPrevisto', 'expectedCloseDate', 'closeDate'],
  closedAt: ['fechadoEm', 'closedAt'],
  lastActivityAt: ['ultimaAtividadeEm', 'lastActivityAt'],
  nextActivityAt: ['proximaAtividadeEm', 'nextActivityAt'],
  lossReason: ['motivoPerda', 'lossReason'],
  stageEnteredAt: ['etapaDesdeEm', 'stageEnteredAt'],
};

export interface PostConnectionReportInput {
  provider: string;
  connectionId?: string;
  /** Registros já normalizados pelo adapter. Oportunidades = `deal` + `lead`;
   * `contact`/`company` entram só no inventário, nunca no pipeline. */
  records: CrmRecord[];
  stages?: CrmPipelineStage[];
  mappingReport?: MappingReportLike;
  /** Total reportado pelo CRM, quando conhecido: se maior que a amostra,
   * o relatório se declara amostra (não finge ser o CRM inteiro). */
  totalReported?: number | null;
  sync?: SyncMetadata | null;
  goal?: GoalInput | null;
  /** Probabilidade padrão por etapa vinda do mapeamento (0–1). Sem ela e sem
   * probabilidade no registro, o negócio fica fora do forecast — contado. */
  stageProbabilities?: Record<string, number>;
  /** Etapas finais mapeadas como "commit" (46 Sofia); sem mapeamento, o
   * cenário comprometido não aparece. */
  commitStageIds?: string[];
  thresholds?: {
    /** Acima disso sem sync OK ⇒ `stale`. Padrão: 2× o intervalo de sync. */
    staleAfterMinutes?: number;
    /** Dias sem atividade para alerta. Padrão: 14. */
    noActivityDays?: number;
  };
  fieldKeys?: Partial<SemanticFieldKeys>;
  /** Relógio injetável para determinismo; padrão: agora. */
  now?: string;
}

export interface CurrencyTotals {
  /** Código da moeda ou `'sem-moeda'` quando o registro não declara moeda. */
  currency: string;
  openCount: number;
  openValue: number | null;
  openWithoutValue: number;
  wonCount: number;
  wonValue: number | null;
  wonWithoutValue: number;
  /** `null` quando não há ganho com valor — nunca 0 fabricado. */
  averageWonTicket: number | null;
}

export interface DashboardData {
  opportunityCount: number;
  openCount: number;
  wonCount: number;
  lostCount: number;
  /** Conversão de fechados: ganhos / (ganhos + perdidos). Não é coorte. */
  closedConversionRate: number | null;
  /** Mediana de `fechadoEm − criadoEm` dos ganhos com ambas as datas. */
  medianSalesCycleDays: number | null;
  salesCycleSampleSize: number;
  /** Valores separados por moeda — proibido somar moedas sem câmbio. */
  byCurrency: CurrencyTotals[];
}

export interface ForecastCurrency {
  currency: string;
  /** Σ valor × probabilidade dos elegíveis; `null` se nenhum elegível. */
  weighted: number | null;
  /** Σ valor dos abertos com valor (teto do cenário), na moeda. */
  openPipelineValue: number | null;
  /** Ponderado só das etapas commit; `null` sem mapeamento de commit. */
  committedWeighted: number | null;
  eligibleCount: number;
  excludedCount: number;
  excludedWithoutValue: number;
  excludedWithoutProbability: number;
}

export interface ForecastData {
  byCurrency: ForecastCurrency[];
  /** Fração dos abertos que entrou no cálculo (qtd). < 1 ⇒ selo "parcial". */
  calculationCoverageCount: number | null;
  /** Abertos sem data prevista de fechamento (balde explícito, nunca distribuído). */
  openWithoutExpectedClose: number;
  /** Forecast ponderado por mês de fechamento previsto (`YYYY-MM`), por moeda. */
  byExpectedCloseMonth: Array<{ month: string; currency: string; weighted: number; count: number }>;
}

export interface GoalData {
  currency: string;
  goalAmount: number;
  wonInPeriod: number;
  wonInPeriodCount: number;
  /** Ganhos sem data de fechamento: fora do período, contados à parte. */
  wonWithoutClosedDate: number;
  attainmentRate: number | null;
  remaining: number;
  goalReached: boolean;
  /** Pipeline aberto com fechamento previsto no período ÷ meta restante. */
  pipelineCoverage: number | null;
  /** Aberto sem data prevista: linha separada, fora da cobertura. */
  openWithoutExpectedCloseValue: number | null;
  /** Dias corridos decorridos ÷ dias corridos do período (declarado). */
  expectedPaceRate: number | null;
  /** Projeção pelo ritmo atual — não é previsão garantida. */
  linearProjection: number | null;
  gapToGoal: number | null;
  dealsNeededAtAverageTicket: number | null;
}

export interface AlertItem {
  id: string;
  label: string;
  /** `false` quando o campo necessário não foi mapeado — não é "zero alertas". */
  evaluable: boolean;
  reason: string | null;
  count: number | null;
  valueByCurrency: Array<{ currency: string; value: number }>;
  /** IDs externos para drill-down (capados); sem PII. */
  externalIds: string[];
}

export interface FunnelStage {
  stageId: string;
  stageLabel: string;
  pipelineId?: string;
  outcome: StageOutcome;
  count: number;
  valueByCurrency: Array<{ currency: string; value: number }>;
  withoutValue: number;
  /** Conversão de ESTOQUE para a próxima etapa (sem histórico, não é coorte). */
  stockConversionToNext: number | null;
  medianDaysInStage: number | null;
}

export interface FunnelData {
  stages: FunnelStage[];
  lossReasons: Array<{ reason: string; count: number; share: number | null }>;
  lostWithoutReason: number;
  lostWithoutReasonShare: number | null;
}

export interface PerformanceRow {
  /** ID externo do responsável ou `'sem-responsavel'` (linha própria). */
  assigneeId: string;
  openCount: number;
  wonCount: number;
  lostCount: number;
  closedConversionRate: number | null;
  wonValueByCurrency: Array<{ currency: string; value: number }>;
  weightedForecastByCurrency: Array<{ currency: string; value: number }>;
  medianSalesCycleDays: number | null;
}

export interface SourceRow {
  /** `sourceId` ou `'nao-informada'` (também é indicador de qualidade). */
  sourceId: string;
  createdCount: number;
  openCount: number;
  wonCount: number;
  lostCount: number;
  closedConversionRate: number | null;
  wonValueByCurrency: Array<{ currency: string; value: number }>;
}

export interface QualityData {
  /** Completude por campo crítico: preenchidos ÷ total de oportunidades. */
  completeness: Array<{ field: string; filled: number; total: number; rate: number | null }>;
  syncErrors: number | null;
  recordsRead: number | null;
}

export interface MetricDefinition {
  metric: string;
  definition: string;
  source: string;
}

export type ReportState = 'ready' | 'empty' | 'not_synced' | 'stale' | 'partial';

export interface PostConnectionReport {
  provider: string;
  connectionId: string | null;
  generatedAt: string;
  state: ReportState;
  /** `true` quando a amostra é menor que o total reportado pelo CRM. */
  isSample: boolean;
  sampleSize: number;
  totalReported: number | null;
  freshness: {
    lastSuccessfulSyncAt: string | null;
    minutesSinceSync: number | null;
    stale: boolean;
    partial: boolean;
  };
  inventoryByKind: Record<string, number>;
  dashboard: Section<DashboardData>;
  forecast: Section<ForecastData>;
  goal: Section<GoalData>;
  alerts: Section<AlertItem[]>;
  funnel: Section<FunnelData>;
  performance: Section<PerformanceRow[]>;
  sources: Section<SourceRow[]>;
  quality: Section<QualityData>;
  definitions: MetricDefinition[];
  notes: string[];
}

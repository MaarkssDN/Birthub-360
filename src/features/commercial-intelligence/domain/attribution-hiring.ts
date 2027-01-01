import type { PeriodMonth } from './core';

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

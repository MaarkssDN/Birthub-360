import type { PeriodMonth } from './core';
import type {
  AverageTicket,
  OpportunityCounts,
  PipelineVelocityStats,
  SalesCycleStats,
} from './executive';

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

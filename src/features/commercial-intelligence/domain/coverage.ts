import type { PeriodMonth } from './core';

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

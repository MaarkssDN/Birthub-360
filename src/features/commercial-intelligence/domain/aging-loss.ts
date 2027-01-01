import type { PeriodMonth } from './core';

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

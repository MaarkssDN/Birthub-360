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

/**
 * Agente 46 · Sofia — Contrato compartilhado do shadow de forecast auditável.
 *
 * Composição entre features acontece via `src/shared/` (regra
 * `no-cross-feature-imports`): commercial-intelligence resolve os inputs do
 * executiveOverview e entrega este contrato; a implementação (crm/forecast)
 * é fiada na raiz de composição (`shared/di/setup.ts`) e emite o log
 * estruturado `forecast_audit_shadow`. Nenhum número exibido muda: o shadow
 * é observação interna, atrás de flag desligada por padrão.
 *
 * O contrato carrega ids de deal só como entrada de cálculo (hash/buckets);
 * o registro de log emitido a partir dele não contém PII nem ids de deal
 * (ver `forecastShadowLogRecord` em crm/forecast).
 */
export interface ForecastShadowDealInput {
  id: string;
  stageId: string;
  /** Valor em centavos inteiros. */
  valueCents: number;
  status: 'OPEN' | 'WON' | 'LOST';
  /** Probabilidade já pontuada pelo motor do overview (0–100). */
  probabilityPercent?: number | null;
  probabilityOrigin?: string;
  expectedCloseAt?: string | null;
  closedAt?: string | null;
}

export interface ForecastShadowStageInput {
  stageId: string;
  /** Probabilidade default da etapa (0–1). */
  defaultProbability: number;
  historicalEnteredCount: number;
  historicalWonCount: number;
}

export interface ForecastShadowInput {
  organizationId: string;
  /** Período mensal 'YYYY-MM'. */
  period: string;
  /** Janela do período [periodStart, periodEnd) em ISO. */
  periodStart: string;
  periodEnd: string;
  asOf: string;
  timezone?: string;
  rulesVersion: string;
  currency?: string;
  goalCents?: number | null;
  scope?: Record<string, string | number | boolean | null>;
  deals: readonly ForecastShadowDealInput[];
  stages: readonly ForecastShadowStageInput[];
}

/** Emissor shadow injetado; nunca deve alterar a resposta do overview. */
export type ForecastShadowEmitter = (input: ForecastShadowInput) => void;

/** Flag do shadow: desligada por padrão, liga só com 'true' explícito. */
export function isForecastAuditShadowEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.FORECAST_AUDIT_SHADOW_ENABLED === 'true';
}

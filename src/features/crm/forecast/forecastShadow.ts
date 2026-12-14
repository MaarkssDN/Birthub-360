import type {
  ForecastShadowEmitter,
  ForecastShadowInput,
} from '../../../shared/contracts/forecastShadow.contract.js';
import type { ForecastAuditEnvelope, ForecastAuditParams } from './forecastAudit.js';
import { buildCanonicalForecastAuditEnvelope } from './forecastAuditAdapter.js';
import { buildForecastGoalReport, type ForecastGoalReport } from './forecastGoal.js';

/**
 * Agente 46 · Sofia — Fiação shadow do envelope auditável.
 *
 * Liga o adapter canônico aos mesmos inputs já resolvidos que alimentam o
 * relatório exibido (`buildForecastGoalReport`), sem exibir número novo e
 * sem mudar nenhum número exibido: `report` é exatamente o relatório atual
 * e `shadow` é só o resumo do envelope para log estruturado interno.
 *
 * O resumo shadow não carrega PII nem ids de deal: sem `contributions` e
 * sem `dealIds` dos buckets — só totais, attainment, contagens por bucket,
 * `semanticWarnings` e `inputHash` para reproduzir o cálculo.
 *
 * O resolvedor real de inputs é o `executiveOverview` de
 * commercial-intelligence: ele entrega o contrato compartilhado
 * (`shared/contracts/forecastShadow.contract.ts`) atrás da flag
 * `FORECAST_AUDIT_SHADOW_ENABLED` (desligada por padrão) e a raiz de
 * composição (`shared/di/setup.ts`) fia `createForecastShadowEmitter` aqui.
 * Sem import direto entre features (regra `no-cross-feature-imports`).
 */
export interface ForecastShadowSummary {
  organizationId: string;
  period: string;
  rulesVersion: string;
  currency: string;
  inputHash: string;
  goalMetric: string | null;
  amountUnit: string | null;
  semanticWarnings: string[];
  totals: ForecastAuditEnvelope['totals'];
  attainment: ForecastAuditEnvelope['attainment'];
  buckets: Array<{ reason: string; count: number; grossCents: number }>;
}

export interface ForecastShadowReport {
  /** Relatório exibido hoje, intocado. */
  report: ForecastGoalReport;
  /** Resumo shadow do envelope; nunca exibido ao cliente nesta fatia. */
  shadow: ForecastShadowSummary;
}

export function summarizeForecastShadowEnvelope(
  envelope: ForecastAuditEnvelope,
): ForecastShadowSummary {
  return {
    organizationId: envelope.organizationId,
    period: envelope.period,
    rulesVersion: envelope.rulesVersion,
    currency: envelope.currency,
    inputHash: envelope.inputHash,
    goalMetric: envelope.goalMetric,
    amountUnit: envelope.amountUnit,
    semanticWarnings: [...envelope.semanticWarnings],
    totals: { ...envelope.totals },
    attainment: { ...envelope.attainment },
    buckets: envelope.buckets.map((bucket) => ({
      reason: bucket.reason,
      count: bucket.count,
      grossCents: bucket.grossCents,
    })),
  };
}

export function buildForecastShadowReport(
  params: ForecastAuditParams & { elapsedFraction?: number | null },
): ForecastShadowReport {
  const report = buildForecastGoalReport({
    deals: params.deals,
    stages: params.stages,
    goalCents: params.goalCents ?? null,
    elapsedFraction: params.elapsedFraction ?? null,
  });
  const envelope = buildCanonicalForecastAuditEnvelope(params);
  return { report, shadow: summarizeForecastShadowEnvelope(envelope) };
}

/** Registro de log estruturado shadow, sem PII e sem ids de deal. */
export function forecastShadowLogRecord(shadow: ForecastShadowSummary): Record<string, unknown> {
  return {
    event: 'forecast_audit_shadow',
    organizationId: shadow.organizationId,
    period: shadow.period,
    rulesVersion: shadow.rulesVersion,
    currency: shadow.currency,
    inputHash: shadow.inputHash,
    goalMetric: shadow.goalMetric,
    amountUnit: shadow.amountUnit,
    semanticWarnings: shadow.semanticWarnings,
    totals: shadow.totals,
    attainment: shadow.attainment,
    buckets: shadow.buckets,
  };
}

/**
 * Emissor shadow fiado no DI: envelope canônico a partir dos inputs do
 * overview, log estruturado sem PII/dealIds via sink injetado (logger).
 */
export function createForecastShadowEmitter(
  sink: (record: Record<string, unknown>) => void,
): ForecastShadowEmitter {
  return (input: ForecastShadowInput) => {
    const envelope = buildCanonicalForecastAuditEnvelope(input);
    sink(forecastShadowLogRecord(summarizeForecastShadowEnvelope(envelope)));
  };
}

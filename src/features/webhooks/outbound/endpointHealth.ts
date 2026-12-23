import type { OutboundDeliveryOutcome } from './retry.js';

/**
 * Desativação automática de endpoint morto (Lia 29, despacho direto 16/12 15:07).
 *
 * Endpoint que só responde 4xx permanente (URL errada, receptor removido)
 * continua recebendo cada evento novo para sempre. Após N permanentes
 * seguidos o endpoint é marcado para desativação com motivo auditável;
 * qualquer entrega com sucesso zera a sequência e reativa a confiança.
 * Falha retentável não desativa — é o circuit breaker quem cuida dela.
 */

export interface EndpointHealth {
  consecutivePermanentFailures: number;
  disabled: boolean;
  disabledReason: string | null;
  lastOutcomeAtMs: number | null;
}

export function createEndpointHealth(): EndpointHealth {
  return {
    consecutivePermanentFailures: 0,
    disabled: false,
    disabledReason: null,
    lastOutcomeAtMs: null,
  };
}

const DEFAULT_THRESHOLD = 10;

export function recordEndpointOutcome(
  health: EndpointHealth,
  input: { outcome: OutboundDeliveryOutcome; nowMs: number; threshold?: number },
): EndpointHealth {
  const threshold =
    typeof input.threshold === 'number' && Number.isFinite(input.threshold) && input.threshold > 0
      ? Math.floor(input.threshold)
      : DEFAULT_THRESHOLD;
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

  if (input.outcome === 'delivered') {
    return {
      consecutivePermanentFailures: 0,
      disabled: false,
      disabledReason: null,
      lastOutcomeAtMs: nowMs,
    };
  }
  if (input.outcome === 'retryable') {
    return { ...health, lastOutcomeAtMs: nowMs };
  }
  const failures = health.consecutivePermanentFailures + 1;
  const disabled = failures >= threshold;
  return {
    consecutivePermanentFailures: failures,
    disabled,
    disabledReason: disabled
      ? `auto-disabled after ${failures} consecutive permanent failures`
      : health.disabledReason,
    lastOutcomeAtMs: nowMs,
  };
}

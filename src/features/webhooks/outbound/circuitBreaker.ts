import type { OutboundDeliveryOutcome } from './retry.js';

/**
 * Circuit breaker por tenant+endpoint (Lia 29, despacho direto 16/12 12:57).
 *
 * Retry com backoff não basta: endpoint caído de um tenant continua recebendo
 * tentativa de cada evento novo, enchendo a fila e atrasando os demais. Após
 * N falhas retentáveis seguidas o circuito abre e as entregas são adiadas sem
 * gastar tentativa; passado o resfriamento, uma única sonda (half-open) testa
 * o receptor — sucesso fecha, falha reabre. Falha permanente (4xx) não abre o
 * circuito: é erro de configuração daquele evento, não do receptor.
 */

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitDecision {
  allowed: boolean;
  state: CircuitState;
  /** Quando negado, ms até poder sondar de novo. */
  retryAfterMs: number;
}

interface Circuit {
  state: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number;
  probeInFlight: boolean;
}

export class TenantEndpointCircuitBreaker {
  private readonly circuits = new Map<string, Circuit>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(options: { failureThreshold?: number; cooldownMs?: number } = {}) {
    this.failureThreshold = positiveInt(options.failureThreshold, 5);
    this.cooldownMs = positiveInt(options.cooldownMs, 60_000);
  }

  private key(organizationId: string, endpointId: string): string {
    return JSON.stringify([
      requireNonEmpty(organizationId, 'organizationId'),
      requireNonEmpty(endpointId, 'endpointId'),
    ]);
  }

  private get(key: string): Circuit {
    let circuit = this.circuits.get(key);
    if (!circuit) {
      circuit = { state: 'closed', consecutiveFailures: 0, openedAtMs: 0, probeInFlight: false };
      this.circuits.set(key, circuit);
    }
    return circuit;
  }

  /** Pode tentar entregar agora? Em half-open só uma sonda por vez. */
  canAttempt(input: {
    organizationId: string;
    endpointId: string;
    nowMs: number;
  }): CircuitDecision {
    const circuit = this.get(this.key(input.organizationId, input.endpointId));
    const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    if (circuit.state === 'open') {
      const remaining = this.cooldownMs - (nowMs - circuit.openedAtMs);
      if (remaining > 0) return { allowed: false, state: 'open', retryAfterMs: remaining };
      circuit.state = 'half-open';
      circuit.probeInFlight = false;
    }
    if (circuit.state === 'half-open') {
      if (circuit.probeInFlight)
        return { allowed: false, state: 'half-open', retryAfterMs: this.cooldownMs };
      circuit.probeInFlight = true;
      return { allowed: true, state: 'half-open', retryAfterMs: 0 };
    }
    return { allowed: true, state: 'closed', retryAfterMs: 0 };
  }

  recordOutcome(input: {
    organizationId: string;
    endpointId: string;
    outcome: OutboundDeliveryOutcome;
    nowMs: number;
  }): CircuitState {
    const circuit = this.get(this.key(input.organizationId, input.endpointId));
    const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    circuit.probeInFlight = false;
    if (input.outcome === 'delivered') {
      circuit.state = 'closed';
      circuit.consecutiveFailures = 0;
      return circuit.state;
    }
    if (input.outcome === 'permanent') return circuit.state;
    circuit.consecutiveFailures += 1;
    if (circuit.state === 'half-open' || circuit.consecutiveFailures >= this.failureThreshold) {
      circuit.state = 'open';
      circuit.openedAtMs = nowMs;
    }
    return circuit.state;
  }
}

function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Circuit breaker ${field} is required (no anonymous circuit)`);
  }
  return value.trim();
}

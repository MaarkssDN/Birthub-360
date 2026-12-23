import {
  computeOutboundWebhookBackoffWithJitter,
  type OutboundWebhookBackoffConfig,
} from './dispatcher.js';

/**
 * Política de retry das entregas de saída (Lia 29, 3ª frente).
 *
 * O worker legado relança QUALQUER erro para o BullMQ: um 400/401/404 permanente
 * consome as 5 tentativas martelando um endpoint que nunca vai aceitar, e um 429
 * com Retry-After é retentado no backoff genérico, ignorando o pedido explícito
 * do receptor. Aqui a decisão é explícita e testável: entregue / retentar com
 * delay calculado / dead-letter imediata.
 */

export type OutboundDeliveryOutcome = 'delivered' | 'retryable' | 'permanent';

export type OutboundDeliveryErrorKind = 'network' | 'timeout' | 'dns' | 'tls' | 'aborted';

const RETRYABLE_STATUSES = new Set([408, 425, 429]);
const RETRYABLE_ERROR_KINDS = new Set<OutboundDeliveryErrorKind>([
  'network',
  'timeout',
  'dns',
  'aborted',
]);

export function classifyOutboundDeliveryOutcome(input: {
  status?: number;
  errorKind?: OutboundDeliveryErrorKind;
}): OutboundDeliveryOutcome {
  if (input.errorKind) {
    // TLS inválido (cert expirado/host errado) não se resolve retentando e pode
    // indicar endpoint sequestrado/mal configurado: permanente, vai para DLQ.
    return RETRYABLE_ERROR_KINDS.has(input.errorKind) ? 'retryable' : 'permanent';
  }
  const status = input.status;
  if (typeof status !== 'number' || !Number.isInteger(status)) return 'permanent';
  if (status >= 200 && status < 300) return 'delivered';
  if (RETRYABLE_STATUSES.has(status) || (status >= 500 && status < 600)) return 'retryable';
  // 3xx (redirect não seguido/mal configurado) e demais 4xx: permanente.
  return 'permanent';
}

/** Retry-After em segundos ou HTTP-date; inválido/ausente => null (usa o backoff). */
export function parseRetryAfterMs(header: string | null | undefined, nowMs: number): number | null {
  if (typeof header !== 'string' || header.trim().length === 0) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1_000;
  // Só IMF-fixdate ("Wed, 21 Oct 2015 07:28:00 GMT"): Date.parse aceita lixo como '-5'.
  if (!/^[A-Za-z]{3},/.test(trimmed)) return null;
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs) || !Number.isFinite(nowMs)) return null;
  return Math.max(0, dateMs - nowMs);
}

export interface OutboundRetryPlan {
  action: 'delivered' | 'retry' | 'dead-letter';
  /** Delay antes da próxima tentativa; 0 quando não há próxima. */
  delayMs: number;
  reason: string;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_HARD_CAP_MS = 3_600_000;

function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

/**
 * `attempt` = tentativas já feitas (1 = a que acabou de falhar).
 * Retry-After do receptor é piso do delay (nunca retentar antes do pedido),
 * limitado por um teto duro para um header abusivo não sequestrar a fila.
 */
export function planOutboundRetry(input: {
  attempt: number;
  maxAttempts?: number;
  status?: number;
  errorKind?: OutboundDeliveryErrorKind;
  retryAfterHeader?: string | null;
  nowMs?: number;
  hardCapMs?: number;
  backoff?: OutboundWebhookBackoffConfig;
}): OutboundRetryPlan {
  const outcome = classifyOutboundDeliveryOutcome(input);
  if (outcome === 'delivered') return { action: 'delivered', delayMs: 0, reason: '2xx' };
  if (outcome === 'permanent') {
    return {
      action: 'dead-letter',
      delayMs: 0,
      reason: input.errorKind
        ? `permanent error: ${input.errorKind}`
        : `permanent HTTP ${input.status}`,
    };
  }

  const attempt = positiveInt(input.attempt, 1);
  const maxAttempts = positiveInt(input.maxAttempts, DEFAULT_MAX_ATTEMPTS);
  if (attempt >= maxAttempts) {
    return {
      action: 'dead-letter',
      delayMs: 0,
      reason: `attempts exhausted (${attempt}/${maxAttempts})`,
    };
  }

  const hardCapMs = positiveInt(input.hardCapMs, DEFAULT_HARD_CAP_MS);
  const backoffMs = computeOutboundWebhookBackoffWithJitter(attempt, input.backoff);
  const retryAfterMs = parseRetryAfterMs(input.retryAfterHeader, input.nowMs ?? Date.now()) ?? 0;
  const delayMs = Math.min(hardCapMs, Math.max(backoffMs, retryAfterMs));
  return {
    action: 'retry',
    delayMs,
    reason: retryAfterMs > backoffMs ? 'retry-after honored' : 'exponential backoff with jitter',
  };
}

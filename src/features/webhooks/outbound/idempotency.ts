import { createHash } from 'node:crypto';

/**
 * Idempotência das entregas de saída (Lia 29).
 *
 * Hoje webhook.service.dispatch gera um `evt_<uuid>` novo a cada chamada e enfileira
 * sem jobId determinístico: um retry do CHAMADOR (não do BullMQ) cria uma segunda
 * entrega lógica do mesmo evento, e o receptor não tem como deduplicar. A chave aqui
 * é determinística por (tenant, endpoint, evento) para virar jobId/idempotency-key:
 * reenviar o mesmo evento para o mesmo endpoint do mesmo tenant colide de propósito;
 * o mesmo eventId em outro tenant/endpoint nunca colide.
 */

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Outbound webhook ${field} is required (fail-closed, no anonymous delivery)`);
  }
  return value.trim();
}

export function buildOutboundDeliveryIdempotencyKey(input: {
  organizationId: string;
  endpointId: string;
  eventId: string;
}): string {
  const organizationId = requireNonEmpty(input.organizationId, 'organizationId');
  const endpointId = requireNonEmpty(input.endpointId, 'endpointId');
  const eventId = requireNonEmpty(input.eventId, 'eventId');
  // JSON de array (não concatenação com separador) evita colisão por fronteira:
  // ("ab","c") e ("a","bc") geram chaves diferentes.
  const digest = createHash('sha256')
    .update(JSON.stringify([organizationId, endpointId, eventId]))
    .digest('hex');
  return `whk_${digest}`;
}

function stableStringify(value: unknown, seen: WeakSet<object>): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('Payload fingerprint: non-finite number');
      return JSON.stringify(value);
    case 'object': {
      if (seen.has(value)) throw new TypeError('Payload fingerprint: circular structure');
      seen.add(value);
      try {
        if (Array.isArray(value)) {
          return `[${value.map((item) => stableStringify(item, seen)).join(',')}]`;
        }
        const entries = Object.entries(value as Record<string, unknown>)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries
          .map(([key, v]) => `${JSON.stringify(key)}:${stableStringify(v, seen)}`)
          .join(',')}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new TypeError(`Payload fingerprint: unsupported type ${typeof value}`);
  }
}

/** Fingerprint estável do payload (ordem de chaves não muda o resultado). */
export function fingerprintOutboundPayload(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload, new WeakSet())).digest('hex');
}

export type OutboundDeliveryClassification = 'new' | 'duplicate' | 'conflict';

/**
 * Mesma chave de idempotência com payload igual = duplicata segura (descartar);
 * mesma chave com payload DIFERENTE = conflito (nunca entregar por cima em silêncio —
 * é sinal de eventId reusado ou bug do produtor). Fingerprint existente malformado
 * também é conflito: fail-closed em vez de presumir duplicata.
 */
export function classifyOutboundDelivery(
  existingFingerprint: string | null | undefined,
  incomingFingerprint: string,
): OutboundDeliveryClassification {
  if (existingFingerprint === null || existingFingerprint === undefined) return 'new';
  if (!/^[0-9a-f]{64}$/.test(existingFingerprint) || !/^[0-9a-f]{64}$/.test(incomingFingerprint)) {
    return 'conflict';
  }
  return existingFingerprint === incomingFingerprint ? 'duplicate' : 'conflict';
}

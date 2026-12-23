import { buildOutboundDeliveryIdempotencyKey } from './idempotency.js';

/**
 * Replay auditado da DLQ (Lia 29, despacho direto 16/12 15:07).
 *
 * Reenviar dead-letter "na mão" tem três riscos: duplicar entrega lógica
 * (chave nova), replay infinito de evento venenoso e replay de outro tenant
 * por id trocado. O plano de replay preserva a chave de idempotência original
 * (receptor deduplica), limita o número de replays, exige tenant conferido e
 * recusa evento velho demais para fazer sentido de negócio.
 */

export interface DlqEntry {
  organizationId: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  enqueuedAtMs: number;
  replayCount: number;
}

export interface DlqReplayPlan {
  idempotencyKey: string;
  replayNumber: number;
  /** Orçamento de tentativas do replay (menor que o original). */
  maxAttempts: number;
}

const MAX_REPLAYS = 3;
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1_000;

export function planDlqReplay(input: {
  entry: DlqEntry;
  expectedOrganizationId: string;
  nowMs: number;
}): DlqReplayPlan {
  const { entry } = input;
  if (!entry || entry.organizationId !== input.expectedOrganizationId) {
    throw new Error('DLQ replay tenant mismatch');
  }
  const replayCount =
    typeof entry.replayCount === 'number' && Number.isFinite(entry.replayCount)
      ? Math.max(0, Math.floor(entry.replayCount))
      : 0;
  if (replayCount >= MAX_REPLAYS) {
    throw new Error(`DLQ replay limit reached (${MAX_REPLAYS}); event requires manual review`);
  }
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  if (!Number.isFinite(entry.enqueuedAtMs) || nowMs - entry.enqueuedAtMs > MAX_EVENT_AGE_MS) {
    throw new Error('DLQ event too old to replay safely');
  }
  return {
    // Mesma chave determinística da entrega original: replay não duplica no receptor.
    idempotencyKey: buildOutboundDeliveryIdempotencyKey({
      organizationId: entry.organizationId,
      endpointId: entry.endpointId,
      eventId: entry.eventId,
    }),
    replayNumber: replayCount + 1,
    maxAttempts: 3,
  };
}

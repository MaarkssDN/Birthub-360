import { redactOutboundPayloadForLog } from './redaction.js';
import {
  classifyOutboundDeliveryOutcome,
  type OutboundDeliveryErrorKind,
  type OutboundDeliveryOutcome,
} from './retry.js';

/**
 * Registro de auditoria de cada tentativa de entrega (Lia 29, lote 40).
 *
 * Sem trilha por tentativa não há como responder "o webhook foi entregue?"
 * nem provar isolamento depois. O registro nasce pronto para persistir/logar:
 * tenant+endpoint+evento obrigatórios, resultado classificado pela mesma
 * regra do retry, erro redigido (nunca corpo/segredo cru) e duração saneada
 * contra relógio torto.
 */

export interface DeliveryAuditRecord {
  organizationId: string;
  endpointId: string;
  eventId: string;
  attempt: number;
  outcome: OutboundDeliveryOutcome;
  httpStatus: number | null;
  durationMs: number;
  error: string | null;
  recordedAtMs: number;
}

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Delivery audit ${field} is required`);
  }
  return value.trim();
}

export function buildDeliveryAuditRecord(input: {
  organizationId: string;
  endpointId: string;
  eventId: string;
  attempt: number;
  httpStatus?: number | null;
  errorKind?: OutboundDeliveryErrorKind;
  error?: unknown;
  startedAtMs: number;
  finishedAtMs: number;
}): DeliveryAuditRecord {
  const attempt =
    typeof input.attempt === 'number' && Number.isFinite(input.attempt)
      ? Math.max(1, Math.floor(input.attempt))
      : 1;
  const started = Number.isFinite(input.startedAtMs) ? input.startedAtMs : input.finishedAtMs;
  const finished = Number.isFinite(input.finishedAtMs) ? input.finishedAtMs : started;
  const httpStatus =
    typeof input.httpStatus === 'number' && Number.isFinite(input.httpStatus)
      ? Math.floor(input.httpStatus)
      : null;

  let error: string | null = null;
  if (input.error !== undefined && input.error !== null) {
    const message = input.error instanceof Error ? input.error.message : String(input.error);
    error = String(redactOutboundPayloadForLog(message)).slice(0, 512);
  }

  return {
    organizationId: requireNonEmpty(input.organizationId, 'organizationId'),
    endpointId: requireNonEmpty(input.endpointId, 'endpointId'),
    eventId: requireNonEmpty(input.eventId, 'eventId'),
    attempt,
    outcome: classifyOutboundDeliveryOutcome({
      status: httpStatus ?? undefined,
      errorKind: input.errorKind,
    }),
    httpStatus,
    durationMs: Math.max(0, Math.floor(finished - started)),
    error,
    recordedAtMs: finished,
  };
}

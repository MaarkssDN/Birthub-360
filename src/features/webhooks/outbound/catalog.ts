/**
 * Catálogo externo de webhooks outbound (Svix) — Agente 29 Lia.
 * Só tipos internos listados aqui são publicados; payload externo é montado
 * por whitelist de IDs/fatos mínimos, nunca é o envelope interno.
 */
import type {
  DomainEventEnvelope,
  DomainEventType,
} from '../../../shared/contracts/domainEventMesh.contract.js';

export interface ExternalEventDefinition {
  internalType: DomainEventType;
  externalType: string;
  /** Campos do payload interno permitidos no payload externo (IDs/fatos mínimos). */
  allowedPayloadFields: readonly string[];
}

export const EXTERNAL_EVENT_CATALOG: readonly ExternalEventDefinition[] = [
  {
    internalType: 'DEAL_WON',
    externalType: 'deal.won',
    allowedPayloadFields: ['dealId', 'leadId', 'value', 'currency'],
  },
  {
    internalType: 'DEAL_LOST',
    externalType: 'deal.lost',
    allowedPayloadFields: ['dealId', 'leadId'],
  },
  {
    internalType: 'CRM_MEETING_SCHEDULED',
    externalType: 'meeting.scheduled',
    allowedPayloadFields: ['meetingId', 'leadId', 'scheduledAt'],
  },
  {
    internalType: 'LEAD_REACTIVATED',
    externalType: 'lead.reactivated',
    allowedPayloadFields: ['leadId'],
  },
];

export interface ExternalWebhookMessage {
  eventType: string;
  payload: Record<string, unknown>;
}

export function findCatalogEntry(
  internalType: DomainEventType,
): ExternalEventDefinition | undefined {
  return EXTERNAL_EVENT_CATALOG.find((e) => e.internalType === internalType);
}

/** Monta a mensagem externa ou devolve null se o tipo não está no catálogo. */
export function toExternalMessage(
  event: DomainEventEnvelope,
): ExternalWebhookMessage | null {
  const entry = findCatalogEntry(event.eventType);
  if (!entry) return null;
  const source =
    event.payload && typeof event.payload === 'object'
      ? (event.payload as Record<string, unknown>)
      : {};
  const payload: Record<string, unknown> = {
    id: event.eventId,
    type: entry.externalType,
    occurredAt: event.occurredAt,
    aggregateId: event.aggregateId,
  };
  for (const field of entry.allowedPayloadFields) {
    const value = source[field];
    if (typeof value === 'string' || typeof value === 'number') {
      payload[field] = value;
    }
  }
  return { eventType: entry.externalType, payload };
}

/**
 * Consumidor `svix-outbound` do DomainEventMesh (outbox existente, REMED-05).
 * Flag por organização: off (default, sem backfill) / shadow / on.
 * Agente 29 Lia.
 */
import { createHash } from 'node:crypto';
import type {
  DomainEventEnvelope,
  DomainEventType,
} from '../../../shared/contracts/domainEventMesh.contract.js';
import { EXTERNAL_EVENT_CATALOG, toExternalMessage } from './catalog.js';
import type { SvixClient } from './svixClient.js';

export type SvixOutboundMode = 'off' | 'shadow' | 'on';

export interface SvixConsumerDeps {
  client: Pick<SvixClient, 'ensureApplication' | 'createMessage'>;
  resolveMode: (organizationId: string) => Promise<SvixOutboundMode>;
}

export const SVIX_CONSUMER_NAME = 'svix-outbound';

export function idempotencyKeyFor(organizationId: string, eventId: string): string {
  return createHash('sha256')
    .update(`${organizationId}:${eventId}:${SVIX_CONSUMER_NAME}`)
    .digest('hex');
}

export function createSvixOutboundHandler(deps: SvixConsumerDeps) {
  return async (event: DomainEventEnvelope): Promise<void> => {
    const message = toExternalMessage(event);
    if (!message) return; // tipo fora do catálogo: não publica, não falha
    const mode = await deps.resolveMode(event.organizationId);
    if (mode === 'off') return; // sem backfill: consumo conclui sem publicar
    await deps.client.ensureApplication(event.organizationId);
    await deps.client.createMessage({
      organizationId: event.organizationId,
      eventId: event.eventId,
      eventType: message.eventType,
      payload: { ...message.payload, mode },
      idempotencyKey: idempotencyKeyFor(event.organizationId, event.eventId),
    });
  };
}

interface MeshLike {
  subscribe: (
    eventType: DomainEventType,
    handler: (event: DomainEventEnvelope) => Promise<void>,
    consumer?: string,
  ) => void;
}

/** Assina o consumidor nos tipos do catálogo. Chamado no bootstrap de workers. */
export function registerSvixOutboundConsumer(mesh: MeshLike, deps: SvixConsumerDeps): void {
  const handler = createSvixOutboundHandler(deps);
  for (const entry of EXTERNAL_EVENT_CATALOG) {
    mesh.subscribe(entry.internalType, handler, SVIX_CONSUMER_NAME);
  }
}

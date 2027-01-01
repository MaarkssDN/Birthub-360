/**
 * Wiring do Svix outbound (Lia 29, commit 9210fd04) no bootstrap — Agente 22 Hugo.
 *
 * Dormente por padrão: sem SVIX_SERVER_URL + SVIX_ADMIN_JWT, nada é montado nem
 * assinado (portal cai no 404 JSON de /api, consumidor não existe). Com as duas
 * variáveis, monta o BFF do portal atrás de authenticateToken + requireTenant e
 * assina o consumidor `svix-outbound` no DomainEventMesh. A entrega por
 * organização continua atrás das flags `webhooks_svix_outbound` (on) /
 * `webhooks_svix_shadow` (shadow); sem flag, modo off (sem backfill).
 * Config parcial (só uma variável) é fail-closed: svixClientFromEnv lança e o
 * boot falha em vez de subir meio-configurado.
 */
import type { Express } from 'express';
import type { FeatureFlagsUseCases } from '../features/feature-flags/application/FeatureFlagsUseCases.js';
import { createSvixPortalRouter } from '../features/webhooks/outbound/portal.routes.js';
import { type SvixClient, svixClientFromEnv } from '../features/webhooks/outbound/svixClient.js';
import {
  registerSvixOutboundConsumer,
  type SvixOutboundMode,
} from '../features/webhooks/outbound/svixConsumer.js';
import { requestContext } from '../lib/async-context.js';
import { logger } from '../lib/logger.js';
import { domainEventMesh } from '../lib/queue/domainEventMesh.service.js';
import type {
  DomainEventEnvelope,
  DomainEventType,
} from '../shared/contracts/domainEventMesh.contract.js';
import { container } from '../shared/di/container.js';
import { authenticateToken } from '../shared/middlewares/authenticateToken.js';
import { requireTenant } from '../shared/middlewares/authorization.js';

export const SVIX_PORTAL_PATH = '/api/webhooks/outbound';

interface MeshLike {
  subscribe: (
    eventType: DomainEventType,
    handler: (event: DomainEventEnvelope) => Promise<void>,
    consumer?: string,
  ) => void;
}

export interface SvixWiringDeps {
  env?: NodeJS.ProcessEnv;
  client?: SvixClient | null;
  resolveMode?: (organizationId: string) => Promise<SvixOutboundMode>;
  mesh?: MeshLike;
}

/** Modo por organização a partir das flags; qualquer falha resolve off (fail-closed). */
export async function resolveSvixModeFromFlags(organizationId: string): Promise<SvixOutboundMode> {
  try {
    const flags = container.resolve<FeatureFlagsUseCases>('FeatureFlagsUseCases');
    return await requestContext.run({ bypassRls: true }, async () => {
      if (await flags.isEnabled('webhooks_svix_outbound', organizationId)) return 'on';
      if (await flags.isEnabled('webhooks_svix_shadow', organizationId)) return 'shadow';
      return 'off';
    });
  } catch (err) {
    logger.error({ err }, 'Svix: falha ao resolver flags da organização; modo off');
    return 'off';
  }
}

function clientFrom(deps: SvixWiringDeps): SvixClient | null {
  return deps.client !== undefined ? deps.client : svixClientFromEnv(deps.env);
}

/** Monta o BFF do portal se o Svix estiver configurado; senão, dormente. */
export function mountSvixPortal(app: Express, deps: SvixWiringDeps = {}): boolean {
  const client = clientFrom(deps);
  if (!client) {
    logger.info('Svix outbound dormente (sem SVIX_SERVER_URL/SVIX_ADMIN_JWT); portal não montado');
    return false;
  }
  app.use(SVIX_PORTAL_PATH, authenticateToken, requireTenant, createSvixPortalRouter(client));
  logger.info({ path: SVIX_PORTAL_PATH }, 'Svix outbound: portal montado');
  return true;
}

/**
 * Contadores por modo (ressalva R2 do G4: shadow antes de enforce, com
 * contadores sem payload). Só modo + total — nunca payload, organização ou
 * qualquer dado do evento.
 */
export const svixModeCounters: Record<SvixOutboundMode, number> = { off: 0, shadow: 0, on: 0 };

function countedResolveMode(
  resolveMode: (organizationId: string) => Promise<SvixOutboundMode>,
): (organizationId: string) => Promise<SvixOutboundMode> {
  return async (organizationId) => {
    const mode = await resolveMode(organizationId);
    svixModeCounters[mode] += 1;
    logger.info({ mode, total: svixModeCounters[mode] }, 'Svix outbound: evento por modo');
    return mode;
  };
}

/** Assina o consumidor no mesh se configurado; deve rodar antes do relay da outbox. */
export function registerSvixConsumer(deps: SvixWiringDeps = {}): boolean {
  const client = clientFrom(deps);
  if (!client) return false;
  registerSvixOutboundConsumer(deps.mesh ?? domainEventMesh, {
    client,
    resolveMode: countedResolveMode(deps.resolveMode ?? resolveSvixModeFromFlags),
  });
  logger.info('Svix outbound: consumidor svix-outbound assinado no DomainEventMesh');
  return true;
}

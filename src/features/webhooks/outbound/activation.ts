/**
 * Preparação de ativação sintética do Svix outbound: composition root que o
 * bootstrap (22/23) chama. Sem SVIX_SERVER_URL/SVIX_ADMIN_JWT no ambiente,
 * nada é registrado e nenhum router é montado (feature dormente).
 * Pré-condição de ativação real (ressalva G4 84aa3172): prova contra
 * servidor/endpoint real — fora desta fatia, sem custódia de segredo.
 * Agente 29 Lia.
 */
import type { Router } from 'express';
import type { DomainEventEnvelope, DomainEventType } from '../../../shared/contracts/domainEventMesh.contract.js';
import { createSvixPortalRouter } from './portal.routes.js';
import { svixClientFromEnv, type SvixClient } from './svixClient.js';
import {
  registerSvixOutboundConsumer,
  type SvixOutboundMode,
} from './svixConsumer.js';

export interface FlagChecker {
  isEnabled: (key: string, organizationId: string) => Promise<boolean>;
}

interface MeshLike {
  subscribe: (
    eventType: DomainEventType,
    handler: (event: DomainEventEnvelope) => Promise<void>,
    consumer?: string,
  ) => void;
}

export function modeResolver(flags: FlagChecker) {
  return async (organizationId: string): Promise<SvixOutboundMode> => {
    if (await flags.isEnabled('webhooks_svix_outbound', organizationId)) return 'on';
    if (await flags.isEnabled('webhooks_svix_shadow', organizationId)) return 'shadow';
    return 'off';
  };
}

export interface SvixActivation {
  client: SvixClient;
  portalRouter: Router;
}

/**
 * Registra o consumidor no mesh e devolve o router do portal para montagem
 * atrás de authenticateToken. Retorna null quando o Svix não está configurado.
 */
export function activateSvixOutbound(deps: {
  mesh: MeshLike;
  flags: FlagChecker;
  env?: NodeJS.ProcessEnv;
  client?: SvixClient;
}): SvixActivation | null {
  const client = deps.client ?? svixClientFromEnv(deps.env);
  if (!client) return null;
  registerSvixOutboundConsumer(deps.mesh, {
    client,
    resolveMode: modeResolver(deps.flags),
  });
  return { client, portalRouter: createSvixPortalRouter(client) };
}

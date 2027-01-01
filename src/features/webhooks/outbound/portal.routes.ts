/**
 * BFF do portal de webhooks outbound (App Portal pronto é fora do OSS).
 * Tenant vem sempre do token; o JWT admin do Svix nunca chega ao navegador.
 * Montagem em src/bootstrap/routes.ts é do Agente 22 (handoff), com
 * authenticateToken antes deste router. Agente 29 Lia.
 */
import { type Request, type Response, Router } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { EXTERNAL_EVENT_CATALOG } from './catalog.js';
import { SvixHttpError, type SvixClient } from './svixClient.js';

const writeRoles = requireRole(['ADMIN', 'GESTOR']);
const readRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[::1\])/i;

/** Defesa em profundidade; a filtragem SSRF do servidor Svix continua valendo. */
export function validateEndpointUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (PRIVATE_HOST.test(url.hostname)) return null;
  return url.toString();
}

export function createSvixPortalRouter(client: SvixClient): Router {
  const router = Router();
  const orgOf = (req: Request) => (req as AuthRequest).user.organizationId;

  const handle =
    (fn: (req: Request, res: Response) => Promise<unknown>) =>
    async (req: Request, res: Response) => {
      try {
        const result = await fn(req, res);
        if (!res.headersSent) res.json(result ?? { ok: true });
      } catch (err) {
        if (err instanceof SvixHttpError) {
          res.status(502).json({ error: 'svix_unavailable', status: err.status });
          return;
        }
        res.status(500).json({ error: 'internal' });
      }
    };

  router.get(
    '/catalog',
    readRoles,
    handle(async () => ({
      eventTypes: EXTERNAL_EVENT_CATALOG.map((e) => e.externalType),
      retention: { deliveredDays: 30, failedDays: 90 },
    })),
  );

  router.get(
    '/endpoints',
    readRoles,
    handle((req) => client.listEndpoints(orgOf(req))),
  );

  router.get(
    '/endpoints/:endpointId',
    readRoles,
    handle((req) => client.getEndpoint(orgOf(req), String(req.params.endpointId))),
  );

  router.post(
    '/endpoints',
    writeRoles,
    handle(async (req, res) => {
      const url = validateEndpointUrl((req.body as { url?: unknown })?.url);
      if (!url) {
        res.status(422).json({ error: 'invalid_endpoint_url' });
        return;
      }
      const requested = (req.body as { filterTypes?: unknown })?.filterTypes;
      const allowed = new Set(EXTERNAL_EVENT_CATALOG.map((e) => e.externalType));
      const filterTypes = Array.isArray(requested)
        ? requested.filter((t): t is string => typeof t === 'string' && allowed.has(t))
        : [];
      await client.ensureApplication(orgOf(req));
      return client.createEndpoint(orgOf(req), { url, filterTypes });
    }),
  );

  router.patch(
    '/endpoints/:endpointId',
    writeRoles,
    handle(async (req, res) => {
      const body = (req.body ?? {}) as { url?: unknown; filterTypes?: unknown };
      const input: { url?: string; filterTypes?: string[] } = {};
      if (body.url !== undefined) {
        const url = validateEndpointUrl(body.url);
        if (!url) {
          res.status(422).json({ error: 'invalid_endpoint_url' });
          return;
        }
        input.url = url;
      }
      if (Array.isArray(body.filterTypes)) {
        const allowed = new Set(EXTERNAL_EVENT_CATALOG.map((e) => e.externalType));
        input.filterTypes = body.filterTypes.filter(
          (t): t is string => typeof t === 'string' && allowed.has(t),
        );
      }
      return client.updateEndpoint(orgOf(req), String(req.params.endpointId), input);
    }),
  );

  router.delete(
    '/endpoints/:endpointId',
    writeRoles,
    handle((req) => client.deleteEndpoint(orgOf(req), String(req.params.endpointId))),
  );

  router.patch(
    '/endpoints/:endpointId/enable',
    writeRoles,
    handle((req) => client.enableEndpoint(orgOf(req), String(req.params.endpointId))),
  );

  router.patch(
    '/endpoints/:endpointId/disable',
    writeRoles,
    handle((req) => client.disableEndpoint(orgOf(req), String(req.params.endpointId))),
  );

  router.post(
    '/endpoints/:endpointId/rotate-secret',
    writeRoles,
    handle((req) =>
      client.rotateEndpointSecret(orgOf(req), String(req.params.endpointId)),
    ),
  );

  router.get(
    '/messages',
    readRoles,
    handle((req) => client.listMessages(orgOf(req))),
  );

  router.get(
    '/messages/:messageId',
    readRoles,
    handle((req) => client.getMessage(orgOf(req), String(req.params.messageId))),
  );

  router.get(
    '/messages/:messageId/attempts',
    readRoles,
    handle((req) => client.listAttempts(orgOf(req), String(req.params.messageId))),
  );

  router.post(
    '/messages/:messageId/resend',
    writeRoles,
    handle((req) => client.resendMessage(orgOf(req), String(req.params.messageId))),
  );

  return router;
}

/**
 * Receptor de operational webhooks do Svix (eventos do próprio servidor:
 * tentativa esgotada, endpoint desabilitado etc.). Rota interna autenticada
 * por assinatura Standard Webhooks com segredo próprio; montagem no
 * bootstrap é do Agente 22. Sem segredo configurado, a rota responde 503
 * (fail-closed), nunca aceita sem verificar. Agente 29 Lia.
 */
import { type Request, type Response, Router } from 'express';
import { ReplayGuard, verifyWebhook, WebhookVerificationError } from './verify.js';

export interface OperationalEvent {
  type: string;
  data: Record<string, unknown>;
}

export type OperationalHandler = (event: OperationalEvent) => Promise<void> | void;

const KNOWN_TYPES = new Set([
  'message.attempt.exhausted',
  'message.attempt.failing',
  'endpoint.disabled',
  'endpoint.created',
  'endpoint.updated',
  'endpoint.deleted',
]);

export function createOperationalWebhookRouter(deps: {
  /** Segredo whsec_ da conta de serviço; vazio = desligado (503). */
  secret: string | undefined;
  handler: OperationalHandler;
  guard?: ReplayGuard;
}): Router {
  const router = Router();
  const guard = deps.guard ?? new ReplayGuard();

  router.post('/', async (req: Request, res: Response) => {
    if (!deps.secret) {
      res.status(503).json({ error: 'operational_webhook_disabled' });
      return;
    }
    const rawBody =
      typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
    try {
      verifyWebhook(
        deps.secret,
        {
          'webhook-id': String(req.headers['webhook-id'] ?? ''),
          'webhook-timestamp': String(req.headers['webhook-timestamp'] ?? ''),
          'webhook-signature': String(req.headers['webhook-signature'] ?? ''),
        },
        rawBody,
      );
    } catch (err) {
      if (err instanceof WebhookVerificationError) {
        res.status(401).json({ error: 'invalid_signature' });
        return;
      }
      throw err;
    }
    if (!guard.claim(String(req.headers['webhook-id']))) {
      res.status(200).json({ ok: true, duplicate: true });
      return;
    }
    let parsed: { type?: unknown; data?: unknown };
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      res.status(422).json({ error: 'invalid_json' });
      return;
    }
    const type = typeof parsed.type === 'string' ? parsed.type : 'unknown';
    const data =
      parsed.data && typeof parsed.data === 'object'
        ? (parsed.data as Record<string, unknown>)
        : {};
    if (KNOWN_TYPES.has(type)) {
      await deps.handler({ type, data });
    }
    res.status(200).json({ ok: true });
  });

  return router;
}

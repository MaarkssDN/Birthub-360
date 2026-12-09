import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: vi.fn().mockResolvedValue('fresh'),
  webhookDeliveryFingerprint: vi.fn(() => 'fp'),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: false }),
}));
vi.mock('@/config/env', () => ({ env: {} }));

// ST204: TRACE/PUT/GET num webhook só-POST devia dar 405 + Allow, não 401 do gate de autenticação.
describe('webhooks de entrada só aceitam POST', () => {
  const cases: Array<[string, string, string, () => Promise<{ router: express.Router }>]> = [
    ['chatwoot', '/webhook', 'POST', async () => ({ router: (await import('@/features/integrations/chatwoot/chatwoot.webhook')).chatwootWebhookRoutes })],
    ['stripe', '/webhook/c1', 'POST', async () => ({ router: (await import('@/features/integrations/stripe/stripe.webhook')).stripeWebhookRoutes })],
    ['bitrix', '/webhook/c1', 'POST', async () => ({ router: (await import('@/features/integrations/bitrix/bitrix.webhook')).bitrixWebhookRoutes })],
    ['birth-voice', '/webhook', 'POST', async () => ({ router: (await import('@/features/integrations/birth-voice/birthVoice.webhook')).birthVoiceWebhookRoutes })],
    ['3cx', '/', 'POST', async () => ({ router: (await import('@/features/integrations/threecx/threecx.routes')).threecxWebhookRouter })],
  ];

  it.each(cases)('%s: método não-POST → 405 com Allow', async (_name, path, _m, load) => {
    const { router } = await load();
    const app = express();
    app.use(router);

    for (const method of ['trace', 'put', 'get', 'delete'] as const) {
      const res = await (request(app) as any)[method](path);
      expect(res.status, `${method}`).toBe(405);
      expect(res.headers.allow).toContain('POST');
    }
  });

  it.each(cases)('%s: POST sem assinatura continua indo ao handler (não 405)', async (_n, path, _m, load) => {
    const { router } = await load();
    const app = express();
    app.use(router);

    const res = await request(app).post(path);

    expect(res.status).not.toBe(405);
  });
});

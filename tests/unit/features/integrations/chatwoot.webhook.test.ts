import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: vi.fn().mockResolvedValue('fresh'),
  webhookDeliveryFingerprint: vi.fn(() => 'fingerprint-de-teste'),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: true }),
}));

import { claimWebhookDelivery, webhookDeliveryFingerprint } from '@/shared/security/webhookReplayGuard';

const mockEnv: { CHATWOOT_WEBHOOK_SECRET?: string } = {};
vi.mock('@/config/env', () => ({ env: mockEnv }));

const SECRET = 'segredo-chatwoot-de-teste';

async function buildApp() {
  const { chatwootWebhookRoutes } = await import('@/features/integrations/chatwoot/chatwoot.webhook');
  const app = express();
  app.use(chatwootWebhookRoutes);
  return app;
}

function signed(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `sha256=${createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex')}`;
  return { body, timestamp, signature };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(claimWebhookDelivery).mockResolvedValue('fresh');
  mockEnv.CHATWOOT_WEBHOOK_SECRET = SECRET;
});

describe('POST /webhook (Chatwoot)', () => {
  it('200 logged para entrega com assinatura válida (caminho feliz)', async () => {
    const { body, timestamp, signature } = signed({ event: 'message_created', account: { id: 7 } });

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'logged' });
  });

  it('401 (fail-closed, nunca 5xx) quando CHATWOOT_WEBHOOK_SECRET não está configurado', async () => {
    mockEnv.CHATWOOT_WEBHOOK_SECRET = undefined;
    const { body, timestamp, signature } = signed({ event: 'message_created', account: { id: 7 } });

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(body);

    expect(res.status).toBe(401);
  });

  it('401 (não 500) quando a requisição chega sem corpo nem Content-Type', async () => {
    const res = await request(await buildApp()).post('/webhook');

    expect(res.status).toBe(401);
  });

  it('401 quando a assinatura não bate com o corpo', async () => {
    const { timestamp, signature } = signed({ event: 'message_created', account: { id: 7 } });

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(JSON.stringify({ event: 'adulterado' }));

    expect(res.status).toBe(401);
  });

  it('corpo assinado mas não-JSON → 400 SEM reivindicar a entrega (retry não vira falso sucesso)', async () => {
    const body = 'isto-nao-e-json';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `sha256=${createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex')}`;

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(body);

    expect(res.status).toBe(400);
    expect(claimWebhookDelivery).not.toHaveBeenCalled();
  });

  it('entrega repetida → 200 duplicate-delivery sem reprocessar', async () => {
    vi.mocked(claimWebhookDelivery).mockResolvedValue('replay');
    const { body, timestamp, signature } = signed({ event: 'message_created', account: { id: 7 } });

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'duplicate-delivery' });
  });

  it('fingerprint usa identidade do evento (conta+conversa+mensagem), não só a assinatura', async () => {
    const { body, timestamp, signature } = signed({
      event: 'message_created',
      account: { id: 7 },
      conversation: { id: 42, inbox_id: 3 },
      message: { id: 99 },
    });

    const res = await request(await buildApp())
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', timestamp)
      .set('X-Chatwoot-Signature', signature)
      .send(body);

    expect(res.status).toBe(200);
    expect(webhookDeliveryFingerprint).toHaveBeenCalledWith(
      'chatwoot-event',
      '7',
      'message_created',
      '42',
      '99',
    );
  });

  it('payload assinado mas malformado (sem account/event) → 400 sem claim, sem falso sucesso', async () => {
    for (const payload of [{}, { event: 'message_created' }, { event: 'x', account: { id: '7' } }]) {
      vi.clearAllMocks();
      vi.mocked(claimWebhookDelivery).mockResolvedValue('fresh');
      const { body, timestamp, signature } = signed(payload);
      const res = await request(await buildApp())
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Chatwoot-Timestamp', timestamp)
        .set('X-Chatwoot-Signature', signature)
        .send(body);
      expect(res.status).toBe(400);
      expect(claimWebhookDelivery).not.toHaveBeenCalled();
    }
  });
});

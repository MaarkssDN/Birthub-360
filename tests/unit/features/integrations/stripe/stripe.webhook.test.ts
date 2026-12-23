import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// Mesmo raciocínio de bitrix.webhook.test.ts: testes de unidade não devem depender do Redis real,
// nem deixar entregas de um `it()` colidirem com o fingerprint de outro.
vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: vi.fn().mockResolvedValue('fresh'),
  webhookDeliveryFingerprint: vi.fn(() => 'fingerprint-de-teste'),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: true }),
}));

const contextStore: { tenantId?: string; bypassRls?: boolean }[] = [];
vi.mock('@/lib/async-context', () => ({
  requestContext: {
    run: async (store: { tenantId?: string; bypassRls?: boolean }, fn: () => unknown) => {
      contextStore.push(store);
      return fn();
    },
  },
}));

const prismaMock = { stripeConnection: { findUnique: vi.fn() } };
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

const SECRET = 'whsec_test_segredo';
const CONNECTION = {
  id: 'conn-1',
  organizationId: 'org-1',
  secretKey: 'sk_test_xxx',
  webhookSecret: SECRET,
};

function signedRequest(payload: Record<string, unknown>, secret = SECRET, timestampSeconds?: number) {
  const body = JSON.stringify(payload);
  const t = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return { body, header: `t=${t},v1=${v1}` };
}

function signedRaw(body: string, secret = SECRET) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return { body, header: `t=${t},v1=${v1}` };
}

async function buildApp() {
  const { stripeWebhookRoutes } = await import('@/features/integrations/stripe/stripe.webhook');
  const app = express();
  app.use(stripeWebhookRoutes);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  contextStore.length = 0;
});

/**
 * BILLING-007: antes desta rota, eventos assíncronos de pagamento (confirmação, estorno, falha) da
 * Stripe não tinham receiver nenhum. Estes testes cobrem autenticidade (assinatura HMAC por
 * conexão, não um segredo global), o escopo deliberadamente estreito (só loga o evento autenticado
 * — reconciliar com Fatura é BILLING-003, ainda não construído) e a garantia de que uma entrega sem
 * assinatura válida nunca é aceita como autêntica.
 */
describe('POST /webhook/:connectionId', () => {
  it('rejeita com 404 quando a conexão não existe, sem distinguir do caso "webhook não configurado"', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(null);
    const app = await buildApp();
    const { body, header } = signedRequest({ id: 'evt_1', type: 'payment_intent.succeeded' });

    const res = await request(app)
      .post('/webhook/conn-inexistente')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(404);
  });

  it('rejeita com 404 quando a conexão existe mas nunca teve um webhookSecret configurado', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue({ ...CONNECTION, webhookSecret: null });
    const app = await buildApp();
    const { body, header } = signedRequest({ id: 'evt_1', type: 'payment_intent.succeeded' });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(404);
  });

  it('rejeita com 401 (não 500) quando a requisição chega sem corpo nem Content-Type', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const res = await request(app).post('/webhook/conn-1');

    expect(res.status).toBe(401);
  });

  it('rejeita com 401 quando a assinatura não bate com o segredo salvo da conexão', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest(
      { id: 'evt_1', type: 'payment_intent.succeeded' },
      'whsec_segredo_errado',
    );

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(401);
  });

  it('rejeita com 401 quando o header Stripe-Signature está ausente', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' }));

    expect(res.status).toBe(401);
  });

  it('aceita com 200 e ignora eventos que este receiver ainda não trata, em vez de derrubar o endpoint no Dashboard da Stripe', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({ id: 'evt_1', type: 'customer.created' });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe('customer.created');
  });

  it('aceita e loga um evento de confirmação de pagamento autenticado, escopado ao tenant certo (RLS)', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_pago_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_123', amount: 4990 } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe('logged-no-reconciliation');
    // Só a resolução do connectionId->organização usa bypassRls (nenhuma escrita acontece hoje,
    // só log) — mesmo raciocínio de bitrix.webhook.test.ts.
    expect(contextStore.some((s) => s.bypassRls === true)).toBe(true);
  });

  it('devolve 200 sem reprocessar quando a mesma entrega já foi vista (replay guard)', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
    vi.mocked(claimWebhookDelivery).mockResolvedValueOnce('replay');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_repetido',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_123' } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe('duplicate-delivery');
  });

  // Correção R3 (item 04/15): forma do evento, janela de dedupe e trilha de auditoria.
  it.each([
    ['null', 'null'],
    ['array', '[{"id":"evt_1","type":"payment_intent.succeeded"}]'],
    ['string', '"payment_intent.succeeded"'],
    ['id numérico', JSON.stringify({ id: 123, type: 'payment_intent.succeeded' })],
    [
      'id objeto (colidiria no fingerprint)',
      JSON.stringify({ id: { x: 1 }, type: 'payment_intent.succeeded' }),
    ],
    [
      'data.object não-objeto',
      JSON.stringify({
        id: 'evt_1',
        type: 'payment_intent.succeeded',
        data: { object: 'pi_1' },
      }),
    ],
  ])('rejeita com 400 (não 500) evento assinado malformado: %s', async (_label, raw) => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRaw(raw);

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(400);
  });

  it('evento ignorado não consome o claim de dedupe', async () => {
  it('FIX-BILLING: evento ignorado não consome o claim de idempotência', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({ id: 'evt_ignorado', type: 'customer.created' });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe('customer.created');
    expect(claimWebhookDelivery).not.toHaveBeenCalled();
  });

  it('dedupe usa TTL de 4 dias (janela de retry da Stripe é de até 3 dias, não 30min)', async () => {
  it('FIX-BILLING: dedupe indisponível em evento financeiro responde 503 (fail-closed, sem falso sucesso)', async () => {
    const { claimWebhookDelivery, webhookDeliveryFingerprint } = await import(
      '@/shared/security/webhookReplayGuard'
    );
    vi.mocked(claimWebhookDelivery).mockResolvedValueOnce('unavailable');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_sem_dedupe',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_123' } },
    });
    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);
    expect(res.status).toBe(503);
    // Fingerprint escopado por tenant+conexão+evento.
    expect(webhookDeliveryFingerprint).toHaveBeenCalledWith('org-1', 'conn-1', 'evt_sem_dedupe');
  it('FIX-BILLING-2: evento financeiro sem objeto identificável é 400 e não consome claim', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({ id: 'evt_sem_objeto', type: 'invoice.paid', data: { object: {} } });
    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);
    expect(res.status).toBe(400);
  it('FIX-BILLING-2: invoice/subscription/dispute são eventos financeiros tratados com TTL de 72h', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_ttl',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_ttl' } },
      id: 'evt_invoice_1',
      type: 'invoice.payment_failed',
      livemode: false,
      data: { object: { id: 'in_123' } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(claimWebhookDelivery).toHaveBeenCalledWith('stripe', 'fingerprint-de-teste', 4 * 24 * 60 * 60);
  });

  it('charge.refunded loga paymentIntentId de object.payment_intent, não o id da Charge', async () => {
    const { logger } = await import('@/lib/logger');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_refund_1',
      type: 'charge.refunded',
      data: { object: { id: 'ch_123', payment_intent: 'pi_456', amount_refunded: 4990 } },
    expect(res.body.outcome).toBe('logged-no-reconciliation');
    expect(claimWebhookDelivery).toHaveBeenCalledWith('stripe', 'fingerprint-de-teste', 72 * 60 * 60);
  it('FIX-BILLING-3: evento live em conexão test é 400 e não consome claim', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
      id: 'evt_live_em_test',
      type: 'payment_intent.succeeded',
      livemode: true,
      data: { object: { id: 'pi_live' } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(200);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ paymentIntentId: 'pi_456', objectId: 'ch_123' }),
      expect.any(String),
    );
    expect(res.status).toBe(400);
    expect(claimWebhookDelivery).not.toHaveBeenCalled();
  });

  it('FIX-BILLING-3: evento com timestamp futuro é 400', async () => {
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evt_futuro',
      type: 'payment_intent.succeeded',
      created: Math.floor(Date.now() / 1000) + 3600,
      data: { object: { id: 'pi_futuro' } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(400);
  });

  it('FIX-BILLING-5: evento com id malformado é 400 e não consome claim', async () => {
    const { claimWebhookDelivery } = await import('@/shared/security/webhookReplayGuard');
    prismaMock.stripeConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const { body, header } = signedRequest({
      id: 'evento-sem-prefixo',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_123' } },
    });

    const res = await request(app)
      .post('/webhook/conn-1')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', header)
      .send(body);

    expect(res.status).toBe(400);
    expect(claimWebhookDelivery).not.toHaveBeenCalled();
  });
});

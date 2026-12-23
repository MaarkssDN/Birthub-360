import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHmac } from 'crypto';

/**
 * Webhook de status de assinatura de ENTRADA (CYC-006, onda 28). Mesmo padrão de teste de
 * `emailReply.webhook.test.ts`: mocka o repositório e bate no handler HTTP real via supertest,
 * com assinatura HMAC de verdade — prova o fail-closed e que a rota nunca aplica um evento sem
 * passar pelo guardrail de transição real (`applySignatureStatusUpdate`, não mockado aqui).
 */

const findByProviderRequestId = vi.fn();
const updateStatus = vi.fn().mockResolvedValue(undefined);
const recordSignatureDealClosure = vi.fn().mockResolvedValue(undefined);

vi.mock('../../../../../src/features/cadence/infra/PrismaSignatureRequestRepository.js', () => ({
  prismaSignatureRequestRepository: {
    create: vi.fn(),
    markSent: vi.fn(),
    findByProviderRequestId: (...args: unknown[]) => findByProviderRequestId(...args),
    updateStatus: (...args: unknown[]) => updateStatus(...args),
    recordSignatureDealClosure: (...args: unknown[]) => recordSignatureDealClosure(...args),
  },
}));

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../../src/shared/security/webhookReplayGuard.js', () => ({
  claimWebhookDelivery: vi.fn().mockResolvedValue('fresh'),
  webhookDeliveryFingerprint: vi.fn(() => 'fingerprint-de-teste'),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: true }),
}));

const mockEnv: Record<string, string | undefined> = {
  SIGNATURE_INBOUND_WEBHOOK_SECRET: 'segredo-signature-teste',
};
vi.mock('../../../../../src/config/env.js', () => ({ env: mockEnv }));

const { signatureStatusWebhookRoutes } =
  await import('../../../../../src/features/integrations/signature/signatureStatus.webhook');

function buildApp() {
  const app = express();
  app.use('/api/webhooks/signature', signatureStatusWebhookRoutes);
  return app;
}

function sign(body: string, secret = 'segredo-signature-teste'): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function statusPayload(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'govbr',
    providerRequestId: 'provider-request-1',
    status: 'signed',
    evidenceRef: 'cert-123',
    ...overrides,
  };
}

async function post(payload: Record<string, unknown>, signature?: string) {
  const body = JSON.stringify(payload);
  return request(buildApp())
    .post('/api/webhooks/signature/webhook')
    .set('x-signature-webhook-signature', signature ?? sign(body))
    .set('Content-Type', 'application/json')
    .send(body);
}

beforeEach(() => {
  mockEnv.SIGNATURE_INBOUND_WEBHOOK_SECRET = 'segredo-signature-teste';
  findByProviderRequestId.mockResolvedValue({
    id: 'request-1',
    organizationId: 'org-1',
    status: 'sent',
    leadId: null,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/webhooks/signature/webhook', () => {
  it('responde 401 (fail-closed, nunca 5xx) quando SIGNATURE_INBOUND_WEBHOOK_SECRET não está configurado', async () => {
    mockEnv.SIGNATURE_INBOUND_WEBHOOK_SECRET = undefined;

    const res = await post(statusPayload());

    expect(res.status).toBe(401);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('responde 401 (não 500) quando a requisição chega sem corpo nem Content-Type', async () => {
    const res = await request(buildApp()).post('/api/webhooks/signature/webhook');

    expect(res.status).toBe(401);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('responde 401 sem assinatura', async () => {
    const body = JSON.stringify(statusPayload());
    const res = await request(buildApp())
      .post('/api/webhooks/signature/webhook')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(401);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('responde 401 com assinatura de outro segredo', async () => {
    const res = await post(statusPayload(), sign(JSON.stringify(statusPayload()), 'outro-segredo'));

    expect(res.status).toBe(401);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('responde 400 quando o corpo assinado não é JSON válido', async () => {
    const body = '{not-json';
    const res = await request(buildApp())
      .post('/api/webhooks/signature/webhook')
      .set('x-signature-webhook-signature', sign(body))
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(400);
  });

  it('responde 400 quando status não é um valor válido do domínio', async () => {
    const res = await post(statusPayload({ status: 'concluido' }));

    expect(res.status).toBe(400);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('assinatura válida + transição válida: aplica e persiste', async () => {
    const res = await post(statusPayload());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'applied' });
    expect(updateStatus).toHaveBeenCalledWith({
      id: 'request-1',
      organizationId: 'org-1',
      status: 'signed',
      evidenceRef: 'cert-123',
      rawWebhookPayload: expect.objectContaining({ status: 'signed' }),
    });
  });

  it('FIX-CRM-RECEITA-28: payload em variante fullwidth/invisível aplica na forma limpa', async () => {
    const res = await post(
      statusPayload({
        provider: 'ｇｏｖｂｒ\u200b',
        providerRequestId: 'ｐｒｏｖｉｄｅｒ-ｒｅｑｕｅｓｔ-１\ufeff',
        status: 'ｓｉｇｎｅｄ\u200b',
        evidenceRef: 'ｃｅｒｔ-１２３\u200b',
      }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'applied' });
    expect(findByProviderRequestId).toHaveBeenCalledWith('govbr', 'provider-request-1');
    expect(updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'signed', evidenceRef: 'cert-123' }),
    );
  });

  it('solicitação inexistente: 200 com outcome ignored (nunca 5xx — reentregar não mudaria nada)', async () => {
    findByProviderRequestId.mockResolvedValueOnce(null);

    const res = await post(statusPayload());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'ignored', reason: 'not-found' });
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('transição inválida (estado terminal já aplicado): 200 com outcome ignored, nunca reverte', async () => {
    findByProviderRequestId.mockResolvedValueOnce({
      id: 'request-1',
      organizationId: 'org-1',
      status: 'signed',
    });

    const res = await post(statusPayload({ status: 'sent' }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, outcome: 'ignored', reason: 'invalid-transition' });
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('500 quando o repositório falha (provedor real deve reentregar)', async () => {
    updateStatus.mockRejectedValueOnce(new Error('boom'));

    const res = await post(statusPayload());

    expect(res.status).toBe(500);
  });

  // ACH-17-01: signature_completed nunca fechava negócio nenhum — cobre o caminho de ponta a
  // ponta pelo próprio handler HTTP (applySignatureStatusUpdate não é mockado neste arquivo).
  describe('ACH-17-01 — fechamento de negócio a partir de signature_completed', () => {
    it('status signed com lead associado: aplica e grava o fechamento do negócio', async () => {
      findByProviderRequestId.mockResolvedValue({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent',
        leadId: 'lead-1',
      });

      const res = await post(statusPayload());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, outcome: 'applied' });
      expect(recordSignatureDealClosure).toHaveBeenCalledTimes(1);
      expect(recordSignatureDealClosure).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          leadId: 'lead-1',
          type: 'signature_completed',
          triggeredBy: 'webhook:govbr',
        }),
      );
    });

    it('status signed sem lead associado: aplica normalmente e não lança erro nem fecha negócio', async () => {
      findByProviderRequestId.mockResolvedValue({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent',
        leadId: null,
      });

      const res = await post(statusPayload());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, outcome: 'applied' });
      expect(recordSignatureDealClosure).not.toHaveBeenCalled();
    });

    it('status diferente de signed (ex.: viewed) nunca fecha negócio, mesmo com lead associado', async () => {
      findByProviderRequestId.mockResolvedValue({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent',
        leadId: 'lead-1',
      });

      const res = await post(statusPayload({ status: 'viewed', evidenceRef: null }));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, outcome: 'applied' });
      expect(recordSignatureDealClosure).not.toHaveBeenCalled();
    });
  });
});

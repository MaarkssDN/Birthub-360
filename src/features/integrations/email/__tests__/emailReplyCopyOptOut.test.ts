import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'test-inbound-email-secret';

vi.mock('@/config/env', () => ({
  env: { EMAIL_INBOUND_WEBHOOK_SECRET: 'test-inbound-email-secret' },
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/async-context', () => ({
  requestContext: { run: async (_store: unknown, fn: () => unknown) => fn() },
}));
vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: vi.fn().mockResolvedValue('fresh'),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: true }),
  webhookDeliveryFingerprint: vi.fn((org: string, id: string) => `${org}:${id}`),
}));

const prismaMock = {
  emailMessage: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  lead: { findFirst: vi.fn(), update: vi.fn() },
  contact: { findFirst: vi.fn(), update: vi.fn() },
  timelineEvent: { create: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@/features/cadence/infra/emailIntentClassifier', () => ({
  emailIntentClassifier: { classify: vi.fn().mockResolvedValue({ intent: 'neutral' }) },
}));
vi.mock('@/features/cadence/infra/PrismaConversationSignalPort', () => ({
  prismaConversationSignalPort: { record: vi.fn().mockResolvedValue(undefined) },
}));
const recordOptOutMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/shared/services/optOutService', () => ({
  isOptOutKeyword: vi.fn((text: string | null) => !!text && /sair/i.test(text.normalize('NFKC'))),
  recordOptOut: (...args: unknown[]) => recordOptOutMock(...args),
}));
vi.mock('@/shared/infra/PrismaOptOutRepository', () => ({ prismaOptOutRepository: {} }));

async function post(payload: Record<string, unknown>) {
  const { emailReplyWebhookRoutes } = await import('../emailReply.webhook.js');
  const app = express();
  app.use(emailReplyWebhookRoutes);
  const raw = JSON.stringify(payload);
  const sig = createHmac('sha256', SECRET).update(Buffer.from(raw, 'utf8')).digest('hex');
  return request(app)
    .post('/webhook')
    .set('Content-Type', 'application/json')
    .set('x-email-inbound-signature', sig)
    .set('x-email-timestamp', String(Math.floor(Date.now() / 1000)))
    .send(raw);
}

describe('FIX-CADENCIAS-41 — réplica de e-mail copiada não perde o opt-out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.emailMessage.findUnique.mockResolvedValue(null);
    prismaMock.emailMessage.create.mockResolvedValue({ id: 'msg-1' });
    prismaMock.emailMessage.findMany.mockResolvedValue([]);
    prismaMock.lead.findFirst
      .mockResolvedValueOnce({ id: 'lead-1' })
      .mockResolvedValue({ contactId: 'contact-1', customFields: {} });
    prismaMock.contact.findFirst.mockResolvedValue({ customFields: {} });
    prismaMock.timelineEvent.create.mockResolvedValue({});
  });

  it('identidade fullwidth/zero-width consulta e grava na forma limpa e registra o opt-out', async () => {
    const res = await post({
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      providerMessageId: 'ｍｓｇ-９９',
      inReplyTo: 'ｏｕｔ-１',
      fromEmail: 'Ｃｌｉｅｎｔｅ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      toEmail: 'ｖｅｎｄａｓ＠ｂｉｒｔｈｈｕｂ．ｃｏｍ．ｂｒ',
      subject: 'ＳＡＩＲ',
      body: 'sair',
      receivedAt: '２０２６-１２-２０T１２:００:００Z',
    });

    expect(res.status).toBe(200);
    expect(prismaMock.emailMessage.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_providerMessageId: {
            organizationId: 'org-1',
            providerMessageId: 'msg-99',
          },
        },
      }),
    );
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-1', organizationId: 'org-1' } }),
    );
    const created = prismaMock.emailMessage.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      organizationId: 'org-1',
      providerMessageId: 'msg-99',
      inReplyTo: 'out-1',
      fromEmail: 'cliente@empresa.com.br',
      toEmail: 'vendas@birthhub.com.br',
      leadId: 'lead-1',
    });
    expect(created.receivedAt.toISOString()).toBe('2026-12-20T12:00:00.000Z');
    expect(recordOptOutMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: 'org-1',
        subject: { leadId: 'lead-1', email: 'cliente@empresa.com.br' },
      }),
    );
    expect(prismaMock.lead.update).toHaveBeenCalled();
    expect(prismaMock.contact.update).toHaveBeenCalled();
  });

  it('identidade obrigatória só-invisível é 400 sem consultar nem gravar', async () => {
    const res = await post({
      organizationId: '\u200b\ufeff',
      providerMessageId: 'msg-1',
      fromEmail: 'cliente@empresa.com.br',
      body: 'sair',
    });
    expect(res.status).toBe(400);
    expect(prismaMock.emailMessage.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.emailMessage.create).not.toHaveBeenCalled();
    expect(recordOptOutMock).not.toHaveBeenCalled();
  });
});

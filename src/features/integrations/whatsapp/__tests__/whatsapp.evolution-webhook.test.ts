import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Webhook de entrada da Evolution API 2.3.8: segredo em header (tempo constante),
 * tenant validado antes de escrever, allowlist de eventos e entrada só via
 * `persistWhatsAppMessage` (STOP mantém opt-out+purga+revoga opt-in lá dentro).
 * Replay: a idempotência é da persistência (organizationId+waMessageId, coberta em
 * whatsappMessage.service.test.ts); aqui provamos que o replay chega com o mesmo id.
 * Dados 100% sintéticos.
 */

const organizationFindUniqueMock = vi.fn();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    organization: { findUnique: (...args: unknown[]) => organizationFindUniqueMock(...args) },
    whatsAppMessage: { findMany: vi.fn() },
    conversationSignal: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/queue/whatsappCommand.queue', () => ({
  enqueueWhatsAppCommand: vi.fn().mockResolvedValue({ id: 'cmd-1' }),
}));
const recordStatusMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../whatsapp.service', () => ({
  getWhatsAppStatus: vi.fn(),
  recordEvolutionWhatsAppStatus: (...args: unknown[]) => recordStatusMock(...args),
}));
const persistMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../whatsappMessage.service', () => ({
  listConversations: vi.fn(),
  persistWhatsAppMessage: (...args: unknown[]) => persistMock(...args),
}));
vi.mock('../whatsappConsent.service', () => ({
  recordWhatsAppOptIn: vi.fn(),
  revokeWhatsAppOptIn: vi.fn(),
}));

const { evolutionWebhookRoutes } = await import('../whatsapp.routes.js');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/whatsapp', evolutionWebhookRoutes);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, error: err.message });
  });
  return app;
}

const SECRET = 'test-webhook-secret';
const ORG = 'org-123';
const messagePayload = {
  event: 'MESSAGES_UPSERT',
  instance: `bh-${ORG}`,
  data: {
    key: { id: 'MSG-1', remoteJid: '5511900000000@s.whatsapp.net', fromMe: false },
    message: { conversation: 'Olá' },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.EVOLUTION_WEBHOOK_SECRET = SECRET;
  organizationFindUniqueMock.mockResolvedValue({ id: ORG });
  persistMock.mockResolvedValue(undefined);
  recordStatusMock.mockResolvedValue(undefined);
});

afterEach(() => {
  delete process.env.EVOLUTION_WEBHOOK_SECRET;
});

describe('POST /api/whatsapp/evolution/webhook', () => {
  it('sem segredo configurado no servidor = 503 e nada é escrito', async () => {
    delete process.env.EVOLUTION_WEBHOOK_SECRET;
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send(messagePayload);
    expect(res.status).toBe(503);
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('segredo errado/ausente = 401 e nada é escrito', async () => {
    const wrong = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', 'errado')
      .send(messagePayload);
    expect(wrong.status).toBe(401);

    const missing = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .send(messagePayload);
    expect(missing.status).toBe(401);
    expect(persistMock).not.toHaveBeenCalled();
    expect(organizationFindUniqueMock).not.toHaveBeenCalled();
  });

  it('payload inválido = 400 sem escrita', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({ event: 42 });
    expect(res.status).toBe(400);
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('evento fora da allowlist é ignorado com 200, sem escrita nem consulta de tenant', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({ event: 'GROUPS_UPSERT', instance: `bh-${ORG}`, data: {} });
    expect(res.status).toBe(200);
    expect(res.body.data.ignored).toBe(true);
    expect(persistMock).not.toHaveBeenCalled();
    expect(organizationFindUniqueMock).not.toHaveBeenCalled();
  });

  it('instância fora do padrão bh-<org> = 400 sem escrita', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({ ...messagePayload, instance: 'instancia-do-cliente' });
    expect(res.status).toBe(400);
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('tenant inexistente = 404 e nada é escrito', async () => {
    organizationFindUniqueMock.mockResolvedValue(null);
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send(messagePayload);
    expect(res.status).toBe(404);
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('mensagem inbound entra só via persistWhatsAppMessage com tenant resolvido', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send(messagePayload);
    expect(res.status).toBe(200);
    expect(organizationFindUniqueMock).toHaveBeenCalledWith({
      where: { id: ORG },
      select: { id: true },
    });
    expect(persistMock).toHaveBeenCalledTimes(1);
    expect(persistMock).toHaveBeenCalledWith({
      organizationId: ORG,
      waMessageId: 'MSG-1',
      direction: 'inbound',
      remoteJid: '5511900000000@s.whatsapp.net',
      body: 'Olá',
    });
  });

  it('STOP inbound é entregue à persistência (opt-out+purga+revoga opt-in acontecem lá)', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({
        ...messagePayload,
        data: { ...messagePayload.data, message: { conversation: 'STOP' } },
      });
    expect(res.status).toBe(200);
    expect(persistMock).toHaveBeenCalledWith(
      expect.objectContaining({ direction: 'inbound', body: 'STOP' }),
    );
  });

  it('replay do mesmo evento chega com o mesmo waMessageId (idempotência na persistência)', async () => {
    const app = buildApp();
    for (let i = 0; i < 2; i++) {
      const res = await request(app)
        .post('/api/whatsapp/evolution/webhook')
        .set('x-evolution-webhook-secret', SECRET)
        .send(messagePayload);
      expect(res.status).toBe(200);
    }
    expect(persistMock).toHaveBeenCalledTimes(2);
    expect(persistMock.mock.calls[0][0].waMessageId).toBe('MSG-1');
    expect(persistMock.mock.calls[1][0].waMessageId).toBe('MSG-1');
  });

  it('CONNECTION_UPDATE e QRCODE_UPDATED espelham status/QR sem persistir mensagem', async () => {
    const app = buildApp();
    const open = await request(app)
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({ event: 'CONNECTION_UPDATE', instance: `bh-${ORG}`, data: { state: 'open' } });
    expect(open.status).toBe(200);
    expect(recordStatusMock).toHaveBeenCalledWith(ORG, 'connected', null);

    const qr = await request(app)
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({
        event: 'QRCODE_UPDATED',
        instance: `bh-${ORG}`,
        data: { qrcode: { base64: 'data:image/png;base64,AAA' } },
      });
    expect(qr.status).toBe(200);
    expect(recordStatusMock).toHaveBeenCalledWith(ORG, 'connecting', 'data:image/png;base64,AAA');
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('mensagem sem key.id/remoteJid = 400 sem escrita', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({ event: 'MESSAGES_UPSERT', instance: `bh-${ORG}`, data: { message: {} } });
    expect(res.status).toBe(400);
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('CONNECTION_UPDATE connecting/close espelham status sem QR', async () => {
    const app = buildApp();
    for (const [state, expected] of [
      ['connecting', 'connecting'],
      ['close', 'disconnected'],
    ] as const) {
      const res = await request(app)
        .post('/api/whatsapp/evolution/webhook')
        .set('x-evolution-webhook-secret', SECRET)
        .send({ event: 'CONNECTION_UPDATE', instance: `bh-${ORG}`, data: { state } });
      expect(res.status).toBe(200);
      expect(recordStatusMock).toHaveBeenCalledWith(ORG, expected, null);
    }
    expect(persistMock).not.toHaveBeenCalled();
  });

  it('mensagem sem texto extraível persiste com body null; outbound usa fromMe', async () => {
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send({
        event: 'MESSAGES_UPSERT',
        instance: `bh-${ORG}`,
        data: {
          key: { id: 'MSG-SEM-TEXTO', remoteJid: '5511900000000@s.whatsapp.net', fromMe: true },
          message: { stickerMessage: {} },
        },
      });
    expect(res.status).toBe(200);
    expect(persistMock).toHaveBeenCalledWith({
      organizationId: ORG,
      waMessageId: 'MSG-SEM-TEXTO',
      direction: 'outbound',
      remoteJid: '5511900000000@s.whatsapp.net',
      body: null,
    });
  });

  it('falha na persistência vai para o error handler (next), não vira 200 silencioso', async () => {
    persistMock.mockRejectedValue(new Error('banco indisponível'));
    const res = await request(buildApp())
      .post('/api/whatsapp/evolution/webhook')
      .set('x-evolution-webhook-secret', SECRET)
      .send(messagePayload);
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });
});

import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Cobertura das rotas HTTP de WhatsApp: RBAC (piso de leitura/gestão), isolamento por
 * organizationId, validação de entrada, enfileiramento (provedor Meta/Baileys fica atrás da
 * fila, mockada) e consentimento OPT-IN/OUT (LGPD). Dados 100% sintéticos.
 */

const prismaMock = {
  whatsAppMessage: { findMany: vi.fn() },
  conversationSignal: { findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

const enqueueMock = vi.fn();
vi.mock('@/lib/queue/whatsappCommand.queue', () => ({
  enqueueWhatsAppCommand: enqueueMock,
}));

const getStatusMock = vi.fn();
vi.mock('../whatsapp.service', () => ({
  getWhatsAppStatus: getStatusMock,
  recordEvolutionWhatsAppStatus: vi.fn().mockResolvedValue(undefined),
}));

const listConversationsMock = vi.fn();
vi.mock('../whatsappMessage.service', () => ({
  listConversations: listConversationsMock,
  persistWhatsAppMessage: vi.fn().mockResolvedValue(undefined),
}));

const recordOptInMock = vi.fn();
const revokeOptInMock = vi.fn();
vi.mock('../whatsappConsent.service', () => ({
  recordWhatsAppOptIn: recordOptInMock,
  revokeWhatsAppOptIn: revokeOptInMock,
}));

const { whatsappRoutes } = await import('../whatsapp.routes.js');

function buildApp(user?: { organizationId: string; id: string; role: string }) {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (user) (req as unknown as { user: typeof user }).user = user;
    next();
  });
  app.use('/wa', whatsappRoutes);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, error: err.message });
  });
  return app;
}

const ORG = 'org-a';
const admin = { organizationId: ORG, id: 'user-1', role: 'ADMIN' };
const sdr = { organizationId: ORG, id: 'user-2', role: 'SDR' };
const viewer = { organizationId: ORG, id: 'user-3', role: 'VISUALIZADOR' };

describe('whatsapp.routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enqueueMock.mockResolvedValue({ id: 'cmd-1' });
  });

  describe('autenticação e autorização', () => {
    it('401 sem usuário autenticado', async () => {
      const res = await request(buildApp()).get('/wa/conversations');
      expect(res.status).toBe(401);
      expect(listConversationsMock).not.toHaveBeenCalled();
    });

    it.each(['/wa/conversations', '/wa/messages', '/wa/signals?leadId=l1', '/wa/status'])(
      'VISUALIZADOR não lê %s (403)',
      async (path) => {
        const res = await request(buildApp(viewer)).get(path);
        expect(res.status).toBe(403);
      },
    );

    it.each(['/wa/connect', '/wa/disconnect', '/wa/consent'])(
      'SDR não acessa %s de gestão (403)',
      async (path) => {
        const res = await request(buildApp(sdr)).post(path).send({});
        expect(res.status).toBe(403);
        expect(enqueueMock).not.toHaveBeenCalled();
      },
    );

    it('VISUALIZADOR não envia mensagem (403)', async () => {
      const res = await request(buildApp(viewer))
        .post('/wa/send')
        .send({ number: '11900000000', text: 'oi' });
      expect(res.status).toBe(403);
      expect(enqueueMock).not.toHaveBeenCalled();
    });
  });

  describe('leitura com isolamento por organização', () => {
    it('GET /conversations usa a organização do token', async () => {
      listConversationsMock.mockResolvedValue([{ id: 'c1' }]);
      const res = await request(buildApp(sdr)).get('/wa/conversations');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: [{ id: 'c1' }] });
      expect(listConversationsMock).toHaveBeenCalledWith(ORG);
    });

    it('GET /messages filtra por org + leadId + telefone normalizado', async () => {
      prismaMock.whatsAppMessage.findMany.mockResolvedValue([{ id: 'm1' }]);
      const res = await request(buildApp(sdr)).get('/wa/messages?leadId=lead-1&phone=11999990000');
      expect(res.status).toBe(200);
      const arg = prismaMock.whatsAppMessage.findMany.mock.calls[0][0];
      expect(arg.where.organizationId).toBe(ORG);
      expect(arg.where.leadId).toBe('lead-1');
      expect(arg.where.phoneE164).toMatch(/^\+?55/);
      expect(arg.take).toBe(50);
    });

    it('GET /messages sem filtros mantém só o filtro de organização', async () => {
      prismaMock.whatsAppMessage.findMany.mockResolvedValue([]);
      await request(buildApp(sdr)).get('/wa/messages');
      expect(prismaMock.whatsAppMessage.findMany.mock.calls[0][0].where).toEqual({
        organizationId: ORG,
      });
    });

    it('GET /signals exige leadId (400)', async () => {
      const res = await request(buildApp(sdr)).get('/wa/signals');
      expect(res.status).toBe(400);
      expect(prismaMock.conversationSignal.findMany).not.toHaveBeenCalled();
    });

    it('GET /signals filtra por organização e lead', async () => {
      prismaMock.conversationSignal.findMany.mockResolvedValue([{ id: 's1' }]);
      const res = await request(buildApp(sdr)).get('/wa/signals?leadId=lead-9');
      expect(res.status).toBe(200);
      expect(prismaMock.conversationSignal.findMany.mock.calls[0][0].where).toEqual({
        organizationId: ORG,
        leadId: 'lead-9',
      });
    });

    it('GET /status consulta o status da organização do token', async () => {
      getStatusMock.mockResolvedValue({ status: 'connecting', qr: 'data:image/png;base64,QR' });
      const res = await request(buildApp(sdr)).get('/wa/status');
      // SDR vê o status, nunca o QR (credencial de vínculo da sessão do tenant).
      expect(res.body.data).toEqual({ status: 'connecting', qr: null });
      expect(getStatusMock).toHaveBeenCalledWith(ORG);
    });

    it('GET /status expõe o QR somente para gestão (ADMIN/GESTOR)', async () => {
      getStatusMock.mockResolvedValue({ status: 'connecting', qr: 'data:image/png;base64,QR' });
      const res = await request(buildApp(admin)).get('/wa/status');
      expect(res.body.data).toEqual({ status: 'connecting', qr: 'data:image/png;base64,QR' });
    });
  });

  describe('comandos enfileirados (provedor atrás da fila)', () => {
    it('POST /connect enfileira com idempotency key e responde 202', async () => {
      const res = await request(buildApp(admin))
        .post('/wa/connect')
        .set('x-idempotency-key', ' k1 ');
      expect(res.status).toBe(202);
      expect(enqueueMock).toHaveBeenCalledWith({ type: 'connect', organizationId: ORG }, 'k1');
    });

    it('POST /disconnect enfileira sem idempotency key quando vazia', async () => {
      const res = await request(buildApp(admin))
        .post('/wa/disconnect')
        .set('x-idempotency-key', '  ');
      expect(res.status).toBe(202);
      expect(enqueueMock).toHaveBeenCalledWith(
        { type: 'disconnect', organizationId: ORG },
        undefined,
      );
    });

    it('POST /send valida number e text (400)', async () => {
      const res = await request(buildApp(sdr)).post('/wa/send').send({ number: '11900000000' });
      expect(res.status).toBe(400);
      expect(enqueueMock).not.toHaveBeenCalled();
    });

    it('POST /send enfileira com a organização do token, ignorando org do body', async () => {
      const res = await request(buildApp(sdr))
        .post('/wa/send')
        .send({ number: '11900000000', text: 'olá', organizationId: 'org-b' });
      expect(res.status).toBe(202);
      expect(enqueueMock).toHaveBeenCalledWith(
        { type: 'send', organizationId: ORG, number: '11900000000', text: 'olá' },
        undefined,
      );
    });

    it('erro do provedor/fila vira resposta de erro observável', async () => {
      enqueueMock.mockRejectedValue(new Error('meta indisponível'));
      const res = await request(buildApp(sdr))
        .post('/wa/send')
        .send({ number: '11900000000', text: 'oi' });
      expect(res.status).toBe(500);
      expect(res.body.error).toBe('meta indisponível');
    });

    it('erro nas leituras propaga ao handler de erro', async () => {
      listConversationsMock.mockRejectedValue(new Error('db fora'));
      prismaMock.whatsAppMessage.findMany.mockRejectedValue(new Error('db fora'));
      prismaMock.conversationSignal.findMany.mockRejectedValue(new Error('db fora'));
      getStatusMock.mockRejectedValue(new Error('db fora'));
      const app = buildApp(sdr);
      for (const path of [
        '/wa/conversations',
        '/wa/messages',
        '/wa/signals?leadId=x',
        '/wa/status',
      ]) {
        expect((await request(app).get(path)).status).toBe(500);
      }
      enqueueMock.mockRejectedValue(new Error('fila fora'));
      const admApp = buildApp(admin);
      expect((await request(admApp).post('/wa/connect')).status).toBe(500);
      expect((await request(admApp).post('/wa/disconnect')).status).toBe(500);
    });
  });

  describe('POST /consent (LGPD)', () => {
    it('400 para action inválida', async () => {
      const res = await request(buildApp(admin))
        .post('/wa/consent')
        .send({ action: 'x', leadId: 'l' });
      expect(res.status).toBe(400);
      expect(recordOptInMock).not.toHaveBeenCalled();
    });

    it('400 sem corpo nem identificador do titular', async () => {
      const app = buildApp(admin);
      expect((await request(app).post('/wa/consent')).status).toBe(400);
      expect((await request(app).post('/wa/consent').send({ action: 'grant' })).status).toBe(400);
    });

    it('grant registra opt-in com autor e fonte padrão', async () => {
      recordOptInMock.mockResolvedValue({ recorded: true });
      const res = await request(buildApp(admin))
        .post('/wa/consent')
        .send({ action: 'grant', contactId: 'ct-1', phone: '11999990000' });
      expect(res.status).toBe(200);
      const [org, input] = recordOptInMock.mock.calls[0];
      expect(org).toBe(ORG);
      expect(input).toMatchObject({
        contactId: 'ct-1',
        leadId: null,
        source: 'manual_record',
        grantedByUserId: 'user-1',
      });
      expect(input.phoneE164).toMatch(/55/);
    });

    it('revoke chama revogação sem telefone quando não informado', async () => {
      revokeOptInMock.mockResolvedValue({ recorded: true });
      const res = await request(buildApp(admin))
        .post('/wa/consent')
        .send({ action: 'revoke', leadId: 'lead-1' });
      expect(res.status).toBe(200);
      expect(revokeOptInMock).toHaveBeenCalledWith(ORG, {
        contactId: null,
        leadId: 'lead-1',
        phoneE164: null,
      });
    });

    it('404 quando o contato não existe na organização', async () => {
      recordOptInMock.mockResolvedValue({ recorded: false, reason: 'contact_not_found' });
      const res = await request(buildApp(admin))
        .post('/wa/consent')
        .send({ action: 'grant', contactId: 'outra-org' });
      expect(res.status).toBe(404);
    });

    it('erro do serviço de consentimento propaga (500)', async () => {
      recordOptInMock.mockRejectedValue(new Error('falha'));
      const res = await request(buildApp(admin))
        .post('/wa/consent')
        .send({ action: 'grant', contactId: 'c' });
      expect(res.status).toBe(500);
    });
  });
});

describe('POST /send — validação de borda', () => {
  it('400 para number/text não-texto ou texto acima do teto, sem enfileirar', async () => {
    for (const body of [
      { number: 11999990000, text: 'oi' },
      { number: '11999990000', text: { x: 1 } },
      { number: '11999990000', text: 'a'.repeat(4097) },
      {},
    ]) {
      const res = await request(buildApp(sdr)).post('/wa/send').send(body);
      expect(res.status).toBe(400);
    }
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});

describe('POST /send — limiter dedicado por organização', () => {
  it('429 após 60 envios/15min da mesma org, sem enfileirar; outra org segue 202', async () => {
    const floodOrg = { organizationId: 'org-flood', id: 'user-9', role: 'SDR' };
    const app = buildApp(floodOrg);
    for (let i = 0; i < 60; i++) {
      const res = await request(app).post('/wa/send').send({ number: '11999990000', text: 'oi' });
      expect(res.status).toBe(202);
    }
    const blocked = await request(app).post('/wa/send').send({ number: '11999990000', text: 'oi' });
    expect(blocked.status).toBe(429);
    expect(enqueueMock).toHaveBeenCalledTimes(60);

    const otherOrg = await request(
      buildApp({ organizationId: 'org-outra', id: 'user-10', role: 'SDR' }),
    )
      .post('/wa/send')
      .send({ number: '11999990000', text: 'oi' });
    expect(otherOrg.status).toBe(202);
  });
});

describe('GET /messages — telefone inválido não degrada para sem filtro', () => {
  it('400 e nenhuma query quando phone não normaliza', async () => {
    const res = await request(buildApp(sdr)).get('/wa/messages?phone=abc');
    expect(res.status).toBe(400);
    expect(prismaMock.whatsAppMessage.findMany).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const FAKE_HUBSPOT_TOKEN = 'test-token';

// Mocks
const mockValidateConnection = vi.fn();
vi.mock('../../../../src/features/integrations/shared/CrmProvider.js', () => ({
  getCrmProvider: vi.fn((key: string) => ({
    providerKey: key,
    displayName: key.toUpperCase(),
    validateConnection: mockValidateConnection,
  })),
  registerCrmProvider: vi.fn(),
  listCrmProviders: vi.fn(() => []),
}));

const mockTestWebhook = vi.fn();
vi.mock('../../../../src/features/integrations/bitrix/service/client.js', () => ({
  testWebhook: (...args: unknown[]) => mockTestWebhook(...args),
  normalizeWebhookUrl: (url: string) => (url.endsWith('/') ? url : `${url}/`),
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const mockPrisma = {
  externalCrmConnection: {
    findFirst: vi.fn(),
  },
  bitrixConnection: {
    findFirst: vi.fn(),
  },
};
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

const { integrationsPingRoutes, INTEGRATIONS_PING_RATE_LIMIT_MAX } = await import(
  '../../../../src/features/integrations/routes/integrationsPing.routes.js'
);
const { AppError } = await import('../../../../src/shared/middlewares/errorHandler.js');

function buildApp(user = { id: 'usr-1', organizationId: 'org-test', role: 'ADMIN' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = user;
    next();
  });
  app.use('/api/integrations', integrationsPingRoutes);
  return app;
}

describe('POST /api/integrations/:id/ping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deve validar com sucesso credenciais do HubSpot em tempo real', async () => {
    mockValidateConnection.mockResolvedValueOnce(true);

    const app = buildApp();
    const res = await request(app)
      .post('/api/integrations/hubspot/ping')
      .send({
        token: FAKE_HUBSPOT_TOKEN,
        domain: 'app.hubspot.com',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.valid).toBe(true);
    expect(res.body.provider).toBe('hubspot');
    expect(mockValidateConnection).toHaveBeenCalledWith({
      apiKey: FAKE_HUBSPOT_TOKEN,
      accessToken: FAKE_HUBSPOT_TOKEN,
      domain: 'app.hubspot.com',
      boardId: undefined,
    });
  });

  it('deve rejeitar credenciais inválidas com erro 400', async () => {
    mockValidateConnection.mockResolvedValueOnce(false);

    const app = buildApp();
    const res = await request(app)
      .post('/api/integrations/pipedrive/ping')
      .send({
        token: 'token-invalido',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.valid).toBe(false);
    expect(res.body.error).toContain('PIPEDRIVE');
  });

  it('deve validar webhook do Bitrix24 em tempo real', async () => {
    mockTestWebhook.mockResolvedValueOnce({ portalDomain: 'test.bitrix24.com.br' });

    const app = buildApp();
    const res = await request(app)
      .post('/api/integrations/bitrix/ping')
      .send({
        webhookUrl: 'https://test.bitrix24.com.br/rest/1/abc12345/',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.valid).toBe(true);
    expect(res.body.portalDomain).toBe('test.bitrix24.com.br');
  });

  it('deve retornar 400 se webhook do Bitrix24 não for informado', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/integrations/bitrix/ping')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toContain('Bitrix24');
  });

  it('deve validar conexão persistida existente pelo id do banco', async () => {
    mockValidateConnection.mockResolvedValueOnce(true);
    mockPrisma.externalCrmConnection.findFirst.mockResolvedValueOnce({
      id: 'conn-uuid-123',
      provider: 'monday',
      label: 'Monday Vendas',
      config: JSON.stringify({ boardId: '98765' }),
      organizationId: 'org-test',
    });

    const app = buildApp();
    const res = await request(app)
      .post('/api/integrations/conn-uuid-123/ping')
      .send({
        token: 'token-monday-novo',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.valid).toBe(true);
    expect(res.body.message).toContain('Monday Vendas');
  });
});

// Falha ao testar conexão persistida existente não é 404 "não suportado":
// 404 é só para ID inexistente neste tenant.
describe('POST /api/integrations/:id/ping — falha em conexão persistida não vira 404', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('provider lança ao validar conexão persistida → 502 sem ecoar o erro do provedor', async () => {
    mockPrisma.externalCrmConnection.findFirst.mockResolvedValueOnce({
      id: 'conn-uuid-456',
      provider: 'hubspot',
      label: 'HubSpot Vendas',
      config: JSON.stringify({ accessToken: 'token-persistido' }),
      organizationId: 'org-test',
    });
    mockValidateConnection.mockRejectedValueOnce(
      new Error('GET https://api.example.test?token=token-persistido falhou'),
    );

    const res = await request(buildApp()).post('/api/integrations/conn-uuid-456/ping').send({});

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.valid).toBe(false);
    expect(res.body.id).toBe('conn-uuid-456');
    expect(res.body.error).not.toContain('token-persistido');
    expect(res.body.error).not.toContain('não suportado');
  });

  it('config persistida ilegível → 502 sem chamar o provider', async () => {
    mockPrisma.externalCrmConnection.findFirst.mockResolvedValueOnce({
      id: 'conn-uuid-789',
      provider: 'monday',
      label: 'Monday Quebrado',
      config: '{json-invalido',
      organizationId: 'org-test',
    });

    const res = await request(buildApp()).post('/api/integrations/conn-uuid-789/ping').send({});

    expect(res.status).toBe(502);
    expect(res.body.valid).toBe(false);
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });

  it('webhook Bitrix persistido lança → 502, não 404', async () => {
    mockPrisma.externalCrmConnection.findFirst.mockResolvedValueOnce(null);
    mockPrisma.bitrixConnection.findFirst.mockResolvedValueOnce({
      id: 'conn-bitrix-1',
      label: 'Bitrix Principal',
      webhookUrl: 'https://test.bitrix24.com.br/rest/1/abc12345/',
      organizationId: 'org-test',
    });
    mockTestWebhook.mockRejectedValueOnce(new Error('rede indisponível'));

    const res = await request(buildApp()).post('/api/integrations/conn-bitrix-1/ping').send({});

    expect(res.status).toBe(502);
    expect(res.body.valid).toBe(false);
    expect(res.body.provider).toBe('bitrix');
  });

  it('falha na consulta da conexão persistida → 502, não 404', async () => {
    mockPrisma.externalCrmConnection.findFirst.mockRejectedValueOnce(new Error('db fora'));

    const res = await request(buildApp()).post('/api/integrations/conn-qualquer/ping').send({});

    expect(res.status).toBe(502);
    expect(res.body.valid).toBe(false);
  });
});

// Schemathesis ST101: valores não-string quebravam `.trim`/`.startsWith` e viravam 500.
describe('POST /api/integrations/ping — entradas não-string não causam 500', () => {
  it.each([123, true, { a: 1 }, ['x']])('provider=%j no body → 404, nunca 500', async (provider) => {
    mockPrisma.externalCrmConnection.findFirst.mockResolvedValue(null);
    mockPrisma.bitrixConnection.findFirst.mockResolvedValue(null);

    const res = await request(buildApp()).post('/api/integrations/ping').send({ provider });

    expect(res.status).toBe(404);
  });

  it('slack com config.webhookUrl numérico → 400, nunca 500', async () => {
    const res = await request(buildApp())
      .post('/api/integrations/slack/ping')
      .send({ config: { webhookUrl: 42 } });

    expect(res.status).toBe(400);
  });

  it('slack com URL válida continua 200 (caminho feliz)', async () => {
    const res = await request(buildApp())
      .post('/api/integrations/slack/ping')
      .send({ webhookUrl: 'https://hooks.slack.com/services/T/B/X' });

    expect(res.status).toBe(200);
  });
});

// Ping em tempo real: erro do provedor não é ecoado ao cliente (pode conter
// URL/credencial); credencial inválida confirmada segue 400.
describe('POST /api/integrations/:id/ping — tempo real não ecoa erro do provedor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('CRM lança com token na mensagem → 502 genérico, sem ecoar o token', async () => {
    mockValidateConnection.mockRejectedValueOnce(
      new Error('GET https://api.example.test?api_key=segredo-crm-123 falhou'),
    );

    const res = await request(buildApp())
      .post('/api/integrations/hubspot/ping')
      .send({ token: 'segredo-crm-123' });

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.valid).toBe(false);
    expect(res.body.error).not.toContain('segredo-crm-123');
    expect(res.body.error).not.toContain('api.example.test');
  });

  it('Bitrix lança erro desconhecido com segredo do webhook → 502 genérico, sem ecoar', async () => {
    mockTestWebhook.mockRejectedValueOnce(
      new Error('fetch https://portal.example.test/rest/1/segredo-bitrix-456/profile.json falhou'),
    );

    const res = await request(buildApp())
      .post('/api/integrations/bitrix/ping')
      .send({ webhookUrl: 'https://portal.example.test/rest/1/segredo-bitrix-456/' });

    expect(res.status).toBe(502);
    expect(res.body.valid).toBe(false);
    expect(res.body.error).not.toContain('segredo-bitrix-456');
  });

  it('Bitrix rejeita webhook (AppError 400 com texto do provedor) → 400 genérico, sem ecoar', async () => {
    mockTestWebhook.mockRejectedValueOnce(
      new AppError('error_description do provedor citando segredo-bitrix-456', 400),
    );

    const res = await request(buildApp())
      .post('/api/integrations/bitrix/ping')
      .send({ webhookUrl: 'https://portal.example.test/rest/1/segredo-bitrix-456/' });

    expect(res.status).toBe(400);
    expect(res.body.valid).toBe(false);
    expect(res.body.error).not.toContain('segredo-bitrix-456');
    expect(res.body.error).toContain('Bitrix24');
  });

  it('Bitrix timeout (AppError 504) → 504 genérico, não 400', async () => {
    mockTestWebhook.mockRejectedValueOnce(new AppError('timeout interno detalhado', 504));

    const res = await request(buildApp())
      .post('/api/integrations/bitrix/ping')
      .send({ webhookUrl: 'https://portal.example.test/rest/1/segredo-bitrix-456/' });

    expect(res.status).toBe(504);
    expect(res.body.valid).toBe(false);
    expect(res.body.error).not.toContain('interno detalhado');
  });

  it('excede o limite de pings da organização → 429 sem chamar o provedor', async () => {
    // Organização própria: o limiter é por tenant e o store vive no router.
    const app = buildApp({ id: 'usr-rl', organizationId: 'org-rate-limit', role: 'ADMIN' });
    const pingSlack = () =>
      request(app)
        .post('/api/integrations/slack/ping')
        .send({ webhookUrl: 'https://hooks.slack.com/services/T000/B000/xxxx' });

    for (let i = 0; i < INTEGRATIONS_PING_RATE_LIMIT_MAX; i += 1) {
      const res = await pingSlack();
      expect(res.status).toBe(200);
    }

    const blocked = await pingSlack();
    expect(blocked.status).toBe(429);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.valid).toBe(false);
    expect(mockValidateConnection).not.toHaveBeenCalled();
    expect(mockTestWebhook).not.toHaveBeenCalled();

    // Outra organização não consome a cota desta (chave é o tenant, não o IP).
    const otherOrg = await request(
      buildApp({ id: 'usr-rl-2', organizationId: 'org-rate-limit-2', role: 'ADMIN' }),
    )
      .post('/api/integrations/slack/ping')
      .send({ webhookUrl: 'https://hooks.slack.com/services/T000/B000/xxxx' });
    expect(otherOrg.status).toBe(200);
  });
});

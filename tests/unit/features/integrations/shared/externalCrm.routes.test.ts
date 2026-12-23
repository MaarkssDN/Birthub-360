import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Handoff Zara (21) → Rita (54): as 2 ops de external-crm documentavam 500
// no OpenAPI. Estes testes fixam o contrato HTTP real corrigido:
// /test → 200/400/404/422 (500 só falha de infraestrutura) e
// /sync → 501 honesto / 404 (sem falso sucesso 200).

const mockValidateConnection = vi.fn();
const mockListConnections = vi.fn();
const mockCreateConnection = vi.fn();
vi.mock('../../../../../src/features/integrations/shared/ExternalCrmService.js', () => {
  class ExternalCrmInvalidConfigError extends Error {
    readonly code = 'INVALID_CONFIG' as const;
    constructor() {
      super('Configuração de conexão CRM externo inválida.');
      this.name = 'ExternalCrmInvalidConfigError';
    }
  }
  return {
    ExternalCrmInvalidConfigError,
    ExternalCrmService: {
      validateConnection: (...args: unknown[]) => mockValidateConnection(...args),
      listConnections: (...args: unknown[]) => mockListConnections(...args),
      createConnection: (...args: unknown[]) => mockCreateConnection(...args),
      deleteConnection: vi.fn(),
    },
  };
});
vi.mock('../../../../../src/features/integrations/shared/ExternalCrmService.js', () => ({
  ExternalCrmService: {
    validateConnection: (...args: unknown[]) => mockValidateConnection(...args),
    listConnections: (...args: unknown[]) => mockListConnections(...args),
    createConnection: vi.fn(),
    deleteConnection: vi.fn(),
  },
}));

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// requireRole fiel ao contrato: só ADMIN/GESTOR passam; demais recebem 403.
vi.mock('../../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole:
    (roles: string[]) =>
    (req: any, res: any, next: any) => {
      if (!roles.includes(req.user?.role)) {
        return res.status(403).send({ error: 'Forbidden' });
      }
      return next();
    },
}));

const { externalCrmRoutes } = await import(
  '../../../../../src/features/integrations/shared/externalCrm.routes.js'
);
const { CrmProviderUnavailableError } = await import(
  '../../../../../src/features/integrations/shared/CrmProvider.js'
);
const { ExternalCrmInvalidConfigError } = await import(
  '../../../../../src/features/integrations/shared/ExternalCrmService.js'
);

function buildApp(
  user: { id?: string; organizationId?: string; role?: string } = {
    id: 'usr-1',
    organizationId: 'org-test',
    role: 'ADMIN',
  },
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = user;
    next();
  });
  app.use('/api/integrations/external-crm', externalCrmRoutes);
  return app;
}

describe('POST /api/integrations/external-crm/:id/test', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('200 quando as credenciais são válidas', async () => {
    mockValidateConnection.mockResolvedValueOnce('valid');

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, valid: true });
    expect(mockValidateConnection).toHaveBeenCalledWith('conn-1', 'org-test');
  });

  it('400 quando o provider recusa as credenciais', async () => {
    mockValidateConnection.mockResolvedValueOnce('invalid');

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, valid: false });
  });

  it('404 (não 400 falso) quando a conexão não existe ou é de outro tenant', async () => {
    mockValidateConnection.mockResolvedValueOnce('not_found');

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-x/test');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: 'Conexão não encontrada.' });
  });

  it('422 quando a configuração da conexão está inválida', async () => {
    mockValidateConnection.mockResolvedValueOnce('invalid_config');

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, valid: false });
  });

  it('502 quando o provider está indisponível (não 400 de credencial)', async () => {
    mockValidateConnection.mockRejectedValueOnce(new CrmProviderUnavailableError('hubspot', 503));

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      success: false,
      valid: false,
      code: 'CRM_PROVIDER_UNAVAILABLE',
    });
  });

  it('500 somente em falha de infraestrutura não mapeável', async () => {
    mockValidateConnection.mockRejectedValueOnce(new Error('database unavailable'));

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  it('401 sem organização no usuário autenticado', async () => {
    const res = await request(buildApp({ id: 'usr-1', role: 'ADMIN' })).post(
      '/api/integrations/external-crm/conn-1/test',
    );

    expect(res.status).toBe(401);
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });

  it('403 para papel fora de ADMIN/GESTOR', async () => {
    const res = await request(
      buildApp({ id: 'usr-2', organizationId: 'org-test', role: 'SDR' }),
    ).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(403);
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });
});

describe('POST /api/integrations/external-crm/:id/sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('501 honesto quando a conexão existe (importação não implementada)', async () => {
    mockListConnections.mockResolvedValueOnce([{ id: 'conn-1', provider: 'hubspot' }]);

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/sync');

    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_IMPLEMENTED' });
  });

  it('404 quando a conexão não existe no tenant', async () => {
    mockListConnections.mockResolvedValueOnce([{ id: 'outra-conn', provider: 'hubspot' }]);

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-x/sync');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: 'Conexão não encontrada.' });
  });

  it('401 sem organização no usuário autenticado', async () => {
    const res = await request(buildApp({ id: 'usr-1', role: 'GESTOR' })).post(
      '/api/integrations/external-crm/conn-1/sync',
    );

    expect(res.status).toBe(401);
    expect(mockListConnections).not.toHaveBeenCalled();
  });
});
describe('POST /api/integrations/external-crm (create — casos negativos)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('400 com details para provider fora do enum, sem chamar o service', async () => {
    const res = await request(buildApp())
      .post('/api/integrations/external-crm')
      .send({ provider: 'salesforce', label: 'SF', config: { accessToken: 'tok-sintetico' } });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Dados inválidos');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(mockCreateConnection).not.toHaveBeenCalled();
  });

  it('400 quando faltam label/config obrigatórios', async () => {
    const res = await request(buildApp())
      .post('/api/integrations/external-crm')
      .send({ provider: 'hubspot' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Dados inválidos');
    expect(mockCreateConnection).not.toHaveBeenCalled();
  });

  it('422 INVALID_CONFIG sem ecoar a config quando a credencial está ausente/inválida', async () => {
    mockCreateConnection.mockRejectedValueOnce(new ExternalCrmInvalidConfigError());

    const res = await request(buildApp())
      .post('/api/integrations/external-crm')
      .send({ provider: 'hubspot', label: 'HS', config: {} });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: 'INVALID_CONFIG' });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');
  });

  it('400 genérico sem vazar mensagem interna em falha não mapeada do service', async () => {
    mockCreateConnection.mockRejectedValueOnce(new Error('detalhe interno do provider'));

    const res = await request(buildApp())
      .post('/api/integrations/external-crm')
      .send({ provider: 'monday', label: 'MD', config: { apiKey: 'tok-sintetico' } });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('detalhe interno');
  });

  it('201 no caminho válido, repassando organizationId do tenant', async () => {
    mockCreateConnection.mockResolvedValueOnce({ id: 'conn-9', provider: 'pipedrive', label: 'PD' });

    const res = await request(buildApp())
      .post('/api/integrations/external-crm')
      .send({ provider: 'pipedrive', label: 'PD', config: { apiKey: 'tok-sintetico' } });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'conn-9', provider: 'pipedrive', label: 'PD' });
    expect(mockCreateConnection).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-test', provider: 'pipedrive' }),
    );
  });

  it('401 sem organização no usuário autenticado', async () => {
    const res = await request(buildApp({ id: 'usr-1', role: 'ADMIN' }))
      .post('/api/integrations/external-crm')
      .send({ provider: 'hubspot', label: 'HS', config: { accessToken: 'tok-sintetico' } });

    expect(res.status).toBe(401);
    expect(mockCreateConnection).not.toHaveBeenCalled();
  });
});

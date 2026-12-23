import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Residual da conferência do PR #835 (registro 2140): os testes de rota de
// external-crm mockavam `requireRole` com um `includes` simplificado, então o
// middleware REAL nunca era exercitado nesta rota. O mock diverge do real:
// sem usuário o mock responde 403 (real: 401 UNAUTHORIZED) e ADMIN sem
// organizationId passa pelo mock até o handler responder 401 (real: o
// middleware barra antes, 403 FORBIDDEN — defesa em profundidade herdada do
// enforceRole, ver src/shared/middlewares/requireRole.ts).
// Aqui só o service e o logger são mockados; `requireRole` é o de produção.

const mockValidateConnection = vi.fn();
vi.mock('../../../../../src/features/integrations/shared/ExternalCrmService.js', () => ({
  ExternalCrmService: {
    validateConnection: (...args: unknown[]) => mockValidateConnection(...args),
    listConnections: vi.fn(),
    createConnection: vi.fn(),
    deleteConnection: vi.fn(),
  },
  ExternalCrmInvalidConfigError: class extends Error {},
}));

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { externalCrmRoutes } = await import(
  '../../../../../src/features/integrations/shared/externalCrm.routes.js'
);

type SyntheticUser = { id?: string; organizationId?: string; role?: string };

function buildApp(user?: SyntheticUser) {
  const app = express();
  app.use(express.json());
  if (user) {
    app.use((req, _res, next) => {
      (req as { user?: SyntheticUser }).user = user;
      next();
    });
  }
  app.use('/api/integrations/external-crm', externalCrmRoutes);
  return app;
}

const testPath = '/api/integrations/external-crm/conn-1/test';

describe('external-crm com requireRole REAL (sem mock do middleware)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValidateConnection.mockResolvedValue('valid');
  });

  it.each(['ADMIN', 'GESTOR'])('permite %s com organização (chega ao handler)', async (role) => {
    const res = await request(
      buildApp({ id: 'usr-1', organizationId: 'org-test', role }),
    ).post(testPath);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, valid: true });
    expect(mockValidateConnection).toHaveBeenCalledWith('conn-1', 'org-test');
  });

  it.each(['CLOSER', 'SDR', 'VISUALIZADOR'])(
    '403 FORBIDDEN para %s, sem chamar o service',
    async (role) => {
      const res = await request(
        buildApp({ id: 'usr-2', organizationId: 'org-test', role }),
      ).post(testPath);

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        success: false,
        code: 'FORBIDDEN',
        requiredRoles: ['ADMIN', 'GESTOR'],
        userRole: role,
      });
      expect(mockValidateConnection).not.toHaveBeenCalled();
    },
  );

  it('403 para papel desconhecido fora da hierarquia', async () => {
    const res = await request(
      buildApp({ id: 'usr-3', organizationId: 'org-test', role: 'SUPER_ADMIN' }),
    ).post(testPath);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 'FORBIDDEN' });
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });

  it('401 UNAUTHORIZED sem usuário autenticado', async () => {
    const res = await request(buildApp()).post(testPath);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });

  // Conforme o código: usuário autenticado SEM organizationId é barrado pelo
  // middleware real com 403 FORBIDDEN antes do handler (o 401 do handler é
  // inalcançável nesta rota). O teste com mock registrava 401 porque o mock
  // deixava passar; este fixa o comportamento real.
  it('403 FORBIDDEN para ADMIN sem organização (middleware barra antes do handler)', async () => {
    const res = await request(buildApp({ id: 'usr-1', role: 'ADMIN' })).post(testPath);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      code: 'FORBIDDEN',
      requiredRoles: ['ADMIN', 'GESTOR'],
      userRole: 'ADMIN',
    });
    expect(mockValidateConnection).not.toHaveBeenCalled();
  });
});

import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../../../../shared/middlewares/errorHandler.js';

const mockEnv = vi.hoisted(() => ({
  AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: 'org-authorized',
  AI_RATE_LIMIT_MAX: 15,
}));
vi.mock('../../../../config/env.js', () => ({ env: mockEnv }));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  logAiUsage: vi.fn(),
  getAiModel: vi.fn(),
}));

vi.mock('../../services/voicebox.service.js', () => ({
  synthesizeSpeech: vi.fn(),
}));

const getSwarmAuditLogsMock = vi.hoisted(() => vi.fn());
vi.mock('../../services/swarmAudit.service.js', () => ({
  getSwarmAuditLogs: (...args: unknown[]) => getSwarmAuditLogsMock(...args),
  logSwarmAction: vi.fn(),
}));

const { agentRoutes } = await import('../agent.routes.js');

function buildApp(userContext?: { id: string; organizationId: string; role: string }) {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (userContext) {
      (req as any).user = userContext;
    }
    next();
  });
  app.use('/api/agent', agentRoutes);
  app.use(errorHandler);
  return app;
}

describe('GET /api/agent/audit-logs — RBAC ADMIN/GESTOR + query zod (Íris 07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSwarmAuditLogsMock.mockResolvedValue({ logs: [{ id: 'log-1' }], total: 1 });
  });

  it('sem autenticação responde 401 e não consulta o serviço', async () => {
    const res = await request(buildApp(undefined)).get('/api/agent/audit-logs');

    expect(res.status).toBe(401);
    expect(getSwarmAuditLogsMock).not.toHaveBeenCalled();
  });

  it.each(['SDR', 'CLOSER', 'VISUALIZADOR'])(
    'papel %s sem permissão responde 403 e não consulta o serviço',
    async (role) => {
      const app = buildApp({ id: 'user-1', organizationId: 'org-1', role });

      const res = await request(app).get('/api/agent/audit-logs');

      expect(res.status).toBe(403);
      expect(getSwarmAuditLogsMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    '/api/agent/audit-logs?result=banana',
    '/api/agent/audit-logs?limit=0',
    '/api/agent/audit-logs?limit=201',
    '/api/agent/audit-logs?offset=-1',
    '/api/agent/audit-logs?desconhecido=1',
  ])('query inválida %s responde 400 e não consulta o serviço', async (url) => {
    const app = buildApp({ id: 'user-1', organizationId: 'org-1', role: 'ADMIN' });

    const res = await request(app).get(url);

    expect(res.status).toBe(400);
    expect(getSwarmAuditLogsMock).not.toHaveBeenCalled();
  });

  it.each(['ADMIN', 'GESTOR'])(
    '%s recebe 200 escopado pela organização da sessão, com filtros e paginação validados',
    async (role) => {
      const app = buildApp({ id: 'user-1', organizationId: 'org-tenant-a', role });

      const res = await request(app).get(
        '/api/agent/audit-logs?agentType=SUPERVISOR&result=success&limit=10&offset=20',
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { logs: [{ id: 'log-1' }], total: 1 } });
      expect(getSwarmAuditLogsMock).toHaveBeenCalledWith({
        organizationId: 'org-tenant-a',
        agentType: 'SUPERVISOR',
        action: undefined,
        result: 'success',
        limit: 10,
        offset: 20,
      });
    },
  );

  it('defaults de paginação: limit 50, offset 0', async () => {
    const app = buildApp({ id: 'user-1', organizationId: 'org-1', role: 'GESTOR' });

    const res = await request(app).get('/api/agent/audit-logs');

    expect(res.status).toBe(200);
    expect(getSwarmAuditLogsMock).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', limit: 50, offset: 0 }),
    );
  });
});

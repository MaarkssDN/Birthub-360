import { beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';

const listConnections = vi.fn();
const validateConnection = vi.fn();

vi.mock('@/features/integrations/shared/ExternalCrmService', () => ({
  ExternalCrmService: {
    listConnections: (...args: unknown[]) => listConnections(...args),
    validateConnection: (...args: unknown[]) => validateConnection(...args),
  },
}));

import { externalCrmRoutes } from '@/features/integrations/shared/externalCrm.routes';

function buildApp(): Express {
  const app = express();
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = {
      id: 'user-1',
      role: 'ADMIN',
      organizationId: 'org-1',
    };
    next();
  });
  app.use('/api/integrations/external-crm', externalCrmRoutes);
  return app;
}

describe('external-crm ops 500 (Ciro 20)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('POST /:id/test devolve 404 quando a conexão não existe no tenant', async () => {
    listConnections.mockResolvedValue([{ id: 'outra', provider: 'hubspot' }]);

    const res = await request(buildApp()).post('/api/integrations/external-crm/inexistente/test');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Conexão não encontrada.' });
    expect(validateConnection).not.toHaveBeenCalled();
  });

  it('POST /:id/test valida credenciais da conexão existente', async () => {
    listConnections.mockResolvedValue([{ id: 'conn-1', provider: 'hubspot' }]);
    validateConnection.mockResolvedValue(true);

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/test');

    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
  });

  it('POST /:id/sync devolve 501 explícito sem falso sucesso', async () => {
    listConnections.mockResolvedValue([{ id: 'conn-1', provider: 'hubspot' }]);

    const res = await request(buildApp()).post('/api/integrations/external-crm/conn-1/sync');

    expect(res.status).toBe(501);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('NOT_IMPLEMENTED');
  });

  it('POST /:id/sync devolve 404 quando a conexão não existe no tenant', async () => {
    listConnections.mockResolvedValue([]);

    const res = await request(buildApp()).post('/api/integrations/external-crm/inexistente/sync');

    expect(res.status).toBe(404);
  });
});

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  createExternalCrmTestLimiter,
  externalCrmTestRateLimitKey,
  isExternalCrmTestRequest,
} from '../../../src/bootstrap/externalCrmTestLimiter.js';

function buildApp(max: number) {
  const app = express();
  // Stub sintético de autenticação: identidade vem de headers de teste.
  app.use((req, _res, next) => {
    const organizationId = req.header('x-org');
    const id = req.header('x-user');
    if (organizationId && id) {
      (req as { user?: unknown }).user = { id, organizationId, role: 'ADMIN' };
    }
    next();
  });
  app.use('/api/integrations/external-crm', createExternalCrmTestLimiter(max));
  app.post('/api/integrations/external-crm/:id/test', (_req, res) =>
    res.send({ success: true, valid: true }),
  );
  app.get('/api/integrations/external-crm', (_req, res) => res.send([]));
  app.post('/api/integrations/external-crm/:id/sync', (_req, res) =>
    res.status(501).send({ success: false }),
  );
  return app;
}

const asUser = (req: request.Test, org = 'org-sintetica', user = 'user-sintetico') =>
  req.set('x-org', org).set('x-user', user);

describe('externalCrmTestLimiter (PR-835 residual)', () => {
  it('chave é tenant+usuário quando autenticado e IP no fallback', () => {
    const authed = {
      user: { id: 'u1', organizationId: 'org1' },
      ip: '203.0.113.9',
    } as never;
    expect(externalCrmTestRateLimitKey(authed)).toBe('external-crm-test:org1:u1');
    const anon = { ip: '203.0.113.9' } as never;
    expect(externalCrmTestRateLimitKey(anon)).toContain('203.0.113.9');
  });

  it('só POST .../:id/test consome a cota', () => {
    expect(
      isExternalCrmTestRequest({ method: 'POST', path: '/api/integrations/external-crm/abc/test' } as never),
    ).toBe(true);
    expect(
      isExternalCrmTestRequest({ method: 'GET', path: '/api/integrations/external-crm/abc/test' } as never),
    ).toBe(false);
    expect(
      isExternalCrmTestRequest({ method: 'POST', path: '/api/integrations/external-crm/abc/sync' } as never),
    ).toBe(false);
    // Sem :id ou aninhada não é a rota :id/test — não consome a cota (Vinícius 126).
    expect(
      isExternalCrmTestRequest({ method: 'POST', path: '/api/integrations/external-crm/test' } as never),
    ).toBe(false);
    expect(
      isExternalCrmTestRequest({ method: 'POST', path: '/api/integrations/external-crm/a/b/test' } as never),
    ).toBe(false);
    // req.path real chega relativo ao mount do router.
    expect(isExternalCrmTestRequest({ method: 'POST', path: '/abc/test' } as never)).toBe(true);
    expect(isExternalCrmTestRequest({ method: 'POST', path: '/test' } as never)).toBe(false);
  });

  it('429 após o limite, sem bloquear outro tenant/usuário nem outras rotas', async () => {
    const app = buildApp(2);
    const path = '/api/integrations/external-crm/conn-sintetica/test';
    await asUser(request(app).post(path)).expect(200);
    await asUser(request(app).post(path)).expect(200);
    const limited = await asUser(request(app).post(path)).expect(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    // Outro usuário do mesmo tenant e outro tenant têm cota própria.
    await asUser(request(app).post(path), 'org-sintetica', 'outro-usuario').expect(200);
    await asUser(request(app).post(path), 'outra-org', 'user-sintetico').expect(200);
    // Rotas irmãs não consomem nem são bloqueadas pela cota do /test.
    await asUser(request(app).get('/api/integrations/external-crm')).expect(200);
    await asUser(request(app).post('/api/integrations/external-crm/conn-sintetica/sync')).expect(501);
  });
});

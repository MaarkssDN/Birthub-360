import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Caracterização do SSO heurístico (item 3, diagnóstico auth 2026-12-13): fixa o
// comportamento ATUAL de /api/auth/sso-providers e /api/auth/sso-discover antes de
// qualquer SAML/OIDC por tenant (adiado por decisão de Marcelo até exigência
// contratual). Não é especificação desejada: domínio genérico cai em Google por
// heurística, sem mapeamento domínio→organização.
vi.mock('../../lib/auth.js', () => ({ auth: { api: {} } }));
vi.mock('../../lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { mountAuthHandler } from '../auth.js';

const SSO_ENV = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
] as const;

function buildApp() {
  const app = express();
  app.use(express.json());
  mountAuthHandler(app);
  return app;
}

describe('SSO heurístico — caracterização', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of SSO_ENV) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of SSO_ENV) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('sso-providers reporta não configurado sem credenciais no ambiente', async () => {
    const res = await request(buildApp()).get('/api/auth/sso-providers');
    expect(res.status).toBe(200);
    expect(res.body.providers.google.configured).toBe(false);
    expect(res.body.providers.microsoft.configured).toBe(false);
  });

  it('sso-discover sem domínio/e-mail responde 400', async () => {
    const res = await request(buildApp()).post('/api/auth/sso-discover').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('sso-discover rejeita entrada com path/query disfarçada', async () => {
    const res = await request(buildApp())
      .post('/api/auth/sso-discover')
      .send({ domain: 'evil.com/?x=outlook.com' });
    expect(res.status).toBe(400);
  });

  it('domínio Microsoft sem credenciais responde 409 SSO_NOT_CONFIGURED', async () => {
    const res = await request(buildApp())
      .post('/api/auth/sso-discover')
      .send({ email: 'user@empresa.onmicrosoft.com' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SSO_NOT_CONFIGURED');
    expect(res.body.provider).toBe('microsoft');
  });

  it('domínio genérico cai em Google por heurística (sem mapa domínio→tenant)', async () => {
    const res = await request(buildApp())
      .post('/api/auth/sso-discover')
      .send({ domain: 'empresa.com.br' });
    expect(res.status).toBe(409);
    expect(res.body.provider).toBe('google');
    expect(res.body.domain).toBe('empresa.com.br');
  });

  it('com credenciais Google no ambiente, domínio genérico responde configurado', async () => {
    process.env.GOOGLE_CLIENT_ID = 'synthetic-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'synthetic-client-secret';
    const res = await request(buildApp())
      .post('/api/auth/sso-discover')
      .send({ domain: 'empresa.com.br' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, provider: 'google', configured: true });
  });
});

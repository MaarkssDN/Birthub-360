import express from 'express';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSvixPortalRouter } from '../portal.routes.js';
import type { SvixClient } from '../svixClient.js';

/**
 * Testes negativos de tenancy/RBAC do BFF: o tenant vem do token e nenhum
 * parâmetro do cliente muda a organização; papel sem escrita não escreve.
 */
const calls: { method: string; org: string }[] = [];
const fakeClient = {
  listEndpoints: vi.fn(async (org: string) => {
    calls.push({ method: 'listEndpoints', org });
    return { data: [] };
  }),
  deleteEndpoint: vi.fn(async (org: string) => {
    calls.push({ method: 'deleteEndpoint', org });
    return {};
  }),
} as unknown as SvixClient;

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = String(req.headers['x-test-role'] ?? 'ADMIN');
    (req as unknown as { user: unknown }).user = {
      id: 'user-1',
      role,
      organizationId: 'org-do-token',
    };
    next();
  });
  app.use('/portal', createSvixPortalRouter(fakeClient));
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(() => server.close());

describe('tenancy e RBAC do BFF do portal', () => {
  it('ignora organizationId vindo do cliente e usa o do token', async () => {
    const res = await fetch(`${base}/portal/endpoints?organizationId=org-alheia`, {
      headers: { 'x-organization-id': 'org-alheia' },
    });
    expect(res.status).toBe(200);
    expect(calls.at(-1)).toEqual({ method: 'listEndpoints', org: 'org-do-token' });
  });

  it('SDR lê mas não exclui endpoint (403 sem chamar o Svix)', async () => {
    const before = calls.length;
    const res = await fetch(`${base}/portal/endpoints/ep-1`, {
      method: 'DELETE',
      headers: { 'x-test-role': 'SDR' },
    });
    expect(res.status).toBe(403);
    expect(calls.length).toBe(before);
  });

  it('VISUALIZADOR não lê o portal (403)', async () => {
    const res = await fetch(`${base}/portal/endpoints`, {
      headers: { 'x-test-role': 'VISUALIZADOR' },
    });
    expect(res.status).toBe(403);
  });
});

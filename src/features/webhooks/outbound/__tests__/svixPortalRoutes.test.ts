import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSvixPortalRouter, validateEndpointUrl } from '../portal.routes.js';
import { type SvixClient, SvixHttpError } from '../svixClient.js';

/**
 * Cobertura das rotas do BFF do portal (CI #860: cobertura nova do arquivo
 * abaixo do gate) + regressão da validação de URL de endpoint contra hosts
 * literais privados/reservados em formas não-canônicas.
 */
const calls: string[] = [];
const record =
  (name: string, result: unknown = { ok: true }) =>
  async (...args: unknown[]) => {
    calls.push(`${name}:${args.map((a) => JSON.stringify(a)).join(',')}`);
    return result;
  };

const fakeClient = {
  ensureApplication: record('ensureApplication'),
  listEndpoints: record('listEndpoints', { data: [] }),
  getEndpoint: record('getEndpoint'),
  createEndpoint: record('createEndpoint'),
  updateEndpoint: record('updateEndpoint'),
  deleteEndpoint: record('deleteEndpoint'),
  enableEndpoint: record('enableEndpoint'),
  disableEndpoint: record('disableEndpoint'),
  rotateEndpointSecret: record('rotateEndpointSecret'),
  listMessages: record('listMessages', { data: [] }),
  getMessage: record('getMessage'),
  listAttempts: record('listAttempts', { data: [] }),
  resendMessage: record('resendMessage'),
} as unknown as SvixClient;

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: unknown }).user = {
      id: 'user-1',
      role: 'ADMIN',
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

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe('rotas do BFF do portal', () => {
  it('catalogo, endpoints e mensagens de leitura', async () => {
    for (const path of [
      '/portal/catalog',
      '/portal/endpoints',
      '/portal/endpoints/ep-1',
      '/portal/messages',
      '/portal/messages/msg-1',
      '/portal/messages/msg-1/attempts',
    ]) {
      const res = await fetch(`${base}${path}`);
      expect(res.status, path).toBe(200);
    }
    expect(calls.some((c) => c.startsWith('getEndpoint:"org-do-token","ep-1"'))).toBe(true);
  });

  it('cria endpoint filtrando filterTypes fora do catalogo', async () => {
    const res = await fetch(
      `${base}/portal/endpoints`,
      json('POST', {
        url: 'https://cliente.example.com/hook',
        filterTypes: ['deal.won', 'tipo.inventado', 42],
      }),
    );
    expect(res.status).toBe(200);
    expect(calls).toContain('ensureApplication:"org-do-token"');
    expect(calls.some((c) => c.includes('"filterTypes":["deal.won"]'))).toBe(true);
  });

  it('rejeita URL invalida/privada na criacao e na atualizacao (422)', async () => {
    for (const url of ['http://cliente.example.com', 'https://[::1]/hook', 42]) {
      const res = await fetch(`${base}/portal/endpoints`, json('POST', { url }));
      expect(res.status).toBe(422);
    }
    const patch = await fetch(
      `${base}/portal/endpoints/ep-1`,
      json('PATCH', { url: 'https://10.0.0.5/hook' }),
    );
    expect(patch.status).toBe(422);
  });

  it('atualiza, habilita, desabilita, rotaciona, exclui e reenvia', async () => {
    const cases: [string, RequestInit][] = [
      ['/portal/endpoints/ep-1', json('PATCH', { filterTypes: ['deal.lost'] })],
      ['/portal/endpoints/ep-1/enable', json('PATCH')],
      ['/portal/endpoints/ep-1/disable', json('PATCH')],
      ['/portal/endpoints/ep-1/rotate-secret', json('POST')],
      ['/portal/endpoints/ep-1', json('DELETE')],
      ['/portal/messages/msg-1/resend', json('POST')],
    ];
    for (const [path, init] of cases) {
      const res = await fetch(`${base}${path}`, init);
      expect(res.status, path).toBe(200);
    }
  });

  it('erro do Svix vira 502 e erro inesperado vira 500', async () => {
    const failing = {
      listEndpoints: vi.fn(async () => {
        throw new SvixHttpError(503, '/api/v1/app/x/endpoint');
      }),
      listMessages: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as SvixClient;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as { user: unknown }).user = {
        id: 'user-1',
        role: 'ADMIN',
        organizationId: 'org-do-token',
      };
      next();
    });
    app.use('/portal', createSvixPortalRouter(failing));
    const srv = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => srv.once('listening', resolve));
    const address = srv.address();
    const root = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    try {
      expect((await fetch(`${root}/portal/endpoints`)).status).toBe(502);
      expect((await fetch(`${root}/portal/messages`)).status).toBe(500);
    } finally {
      srv.close();
    }
  });
});

describe('validateEndpointUrl — hosts literais privados', () => {
  it('rejeita formas nao-canonicas e reservadas', () => {
    for (const url of [
      'https://0.0.0.0/hook',
      'https://[::]/hook',
      'https://[::ffff:127.0.0.1]/hook',
      'https://[::ffff:10.0.0.1]/hook',
      'https://[fe80::1]/hook',
      'https://[fd00::1]/hook',
      'https://localhost./hook',
      'https://foo.localhost/hook',
      'https://100.64.0.1/hook',
      'https://198.18.0.1/hook',
      'https://224.0.0.1/hook',
      'https://0x7f000001/hook',
      'not-a-url',
    ]) {
      expect(validateEndpointUrl(url), url).toBeNull();
    }
    expect(validateEndpointUrl(undefined)).toBeNull();
  });

  it('aceita host publico', () => {
    expect(validateEndpointUrl('https://hooks.cliente.com.br/svix')).toContain(
      'https://hooks.cliente.com.br/svix',
    );
    expect(validateEndpointUrl('https://8.8.8.8/hook')).toContain('8.8.8.8');
  });
});

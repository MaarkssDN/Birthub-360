/**
 * Regressão do fuzz Schemathesis (PR #567, ST204): método não declarado numa rota EXISTENTE deve
 * responder 405 + Allow (inclusive métodos não padrão como QUERY); rota inexistente segue 404.
 */
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      signOut: { path: '/sign-out', options: { method: 'POST' } },
      getSession: { path: '/get-session', options: { method: ['GET', 'POST'] } },
      callback: { path: '/callback/:id', options: { method: ['GET', 'POST'] } },
    },
  },
}));
vi.mock('better-auth/node', () => ({
  toNodeHandler: () => (req: http.IncomingMessage, res: http.ServerResponse) => {
    // Better Auth real: POST /get-session é declarado mas recusado com 405 SEM `Allow`.
    res.statusCode = req.url?.includes('get-session') && req.method === 'POST' ? 405 : 200;
    res.end('ba-ok');
  },
}));

import { mountAuthHandler } from '../../../../src/bootstrap/auth.js';
import {
  apiNotFoundOrMethodNotAllowed,
  expressAllowedMethods,
} from '../../../../src/shared/http/methodNotAllowed.js';

let server: http.Server | undefined;

function call(app: express.Express, method: string, path: string) {
  return new Promise<{ status: number; allow: string | undefined; body: string }>(
    (resolve, reject) => {
      server = app.listen(0, () => {
        const { port } = server!.address() as AddressInfo;
        const req = http.request({ port, method, path }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () =>
            resolve({ status: res.statusCode!, allow: res.headers.allow as string, body }),
          );
        });
        req.on('error', reject);
        req.end();
      });
    },
  );
}

/** Middleware estilo Connect (ex.: `vite.middlewares`): `.stack` de {route, handle} SEM `.match`. */
function connectStyleMiddleware() {
  const mw: any = (_req: unknown, _res: unknown, next: () => void) => next();
  mw.stack = [
    { route: '', handle: () => undefined },
    { route: '/x', handle: () => undefined },
  ];
  return mw;
}

function buildApp() {
  const app = express();
  app.use(connectStyleMiddleware()); // sub-stack sem Layer.match não pode derrubar o varrimento
  app.use(
    '/assets',
    Object.assign(() => undefined, { stack: 'Error: stack string' }),
  );
  const leads = express.Router();
  leads.get('/:id', (_req, res) => void res.json({ ok: true }));
  leads.post('/', (_req, res) => void res.status(201).json({ ok: true }));
  mountAuthHandler(app);
  app.use('/api/leads', leads);
  app.use('/api', apiNotFoundOrMethodNotAllowed(app));
  return app;
}

afterEach(() => {
  server?.close();
  server = undefined;
});

describe('405 + Allow para método não declarado (ST204)', () => {
  it('QUERY /api/auth/sign-out → 405 com Allow (Better Auth)', async () => {
    const r = await call(buildApp(), 'QUERY', '/api/auth/sign-out');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('POST, OPTIONS');
  });

  it('GET /api/auth/sign-out (declarado só POST) → 405', async () => {
    expect((await call(buildApp(), 'GET', '/api/auth/sign-out')).status).toBe(405);
  });

  it('método declarado segue para o handler do Better Auth (caminho feliz)', async () => {
    const r = await call(buildApp(), 'POST', '/api/auth/sign-out');
    expect(r.status).toBe(200);
    expect(r.body).toBe('ba-ok');
  });

  it('rota com parâmetro e múltiplos métodos: QUERY → 405, POST → handler', async () => {
    const app = buildApp();
    expect((await call(app, 'QUERY', '/api/auth/callback/google')).allow).toBe(
      'GET, HEAD, POST, OPTIONS',
    );
    expect((await call(buildApp(), 'POST', '/api/auth/callback/google')).status).toBe(200);
  });

  it('QUERY em rota Express do /api/auth (sso-providers) → 405 com Allow: GET, HEAD, OPTIONS', async () => {
    const app = express();
    app.get('/api/auth/sso-providers', (_req, res) => void res.json({}));
    mountAuthHandler(app);
    const r = await call(app, 'QUERY', '/api/auth/sso-providers');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('GET, HEAD, OPTIONS');
  });

  it('rota inexistente em /api/auth continua indo ao handler (não mascara 404)', async () => {
    const r = await call(buildApp(), 'QUERY', '/api/auth/nao-existe');
    expect(r.status).toBe(200); // handler do Better Auth decide (aqui, stub)
  });

  it('QUERY/DELETE em rota só-GET de /api/leads → 405; método declarado → 200', async () => {
    const q = await call(buildApp(), 'QUERY', '/api/leads/abc');
    expect(q.status).toBe(405);
    expect(q.allow).toBe('GET, HEAD, OPTIONS');
    expect((await call(buildApp(), 'DELETE', '/api/leads/abc')).status).toBe(405);
    expect((await call(buildApp(), 'GET', '/api/leads/abc')).status).toBe(200);
  });

  it('TRACE em rota existente → 405 com Allow; em rota inexistente → 404', async () => {
    const t = await call(buildApp(), 'TRACE', '/api/leads');
    expect(t.status).toBe(405);
    expect(t.allow).toBe('POST, OPTIONS');
    expect((await call(buildApp(), 'TRACE', '/api/nada')).status).toBe(404);
  });

  it('rota inexistente em /api → 404 mesmo com método não padrão', async () => {
    const r = await call(buildApp(), 'QUERY', '/api/nao-existe');
    expect(r.status).toBe(404);
    expect(r.allow).toBeUndefined();
  });

  it('path hostil (metacaracteres de regex, muito longo) não quebra nem vira 405', async () => {
    const hostile = '/api/leads/' + '(a+)+$[\\](?:*|{9999}'.repeat(3);
    const r = await call(buildApp(), 'QUERY', hostile);
    expect([404, 405]).toContain(r.status);
    const long = await call(buildApp(), 'QUERY', '/api/' + 'a'.repeat(5000));
    expect(long.status).toBe(404);
    expect(long.allow).toBeUndefined();
  });

  it('expressAllowedMethods: caminho normal casa; acima do limite de tamanho é ignorado', () => {
    const app = express();
    app.get('/api/x', (_req, res) => void res.end());
    expect([...expressAllowedMethods(app, '/api/x')]).toEqual(['GET']);
    expect(expressAllowedMethods(app, '/api/' + 'a'.repeat(5000)).size).toBe(0);
  });

  it('regressão: sign-up real (POST declarado) com middleware Connect montado NÃO vira 500', async () => {
    const r = await call(buildApp(), 'POST', '/api/auth/sign-out');
    expect(r.status).toBe(200);
    expect(r.body).toBe('ba-ok');
    const m = await call(buildApp(), 'QUERY', '/api/auth/sign-out');
    expect(m.status).toBe(405);
  });

  it('introspecção que lança falha aberta: devolve conjunto vazio (segue ao handler/404), nunca propaga', () => {
    const fakeApp: any = {
      router: {
        stack: [
          {
            match() {
              throw new Error('boom');
            },
          },
        ],
      },
    };
    expect(expressAllowedMethods(fakeApp, '/api/leads/1').size).toBe(0);
    expect(expressAllowedMethods({} as any, '/api/leads/1').size).toBe(0);
  });

  it('405 emitido pelo próprio Better Auth ganha Allow (POST /get-session → Allow: GET, HEAD, OPTIONS)', async () => {
    const r = await call(buildApp(), 'POST', '/api/auth/get-session');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('GET, HEAD, OPTIONS');
    const ok = await call(buildApp(), 'GET', '/api/auth/get-session');
    expect(ok.status).toBe(200);
    expect(ok.allow).toBeUndefined();
  });

  it('regressão: catch-all da SPA (app.get("/{*splat}")) registrado DEPOIS não vira "GET permitido"', async () => {
    const app = express();
    const leads = express.Router();
    leads.post('/run', (_req, res) => void res.json({ ok: true }));
    leads.get('/ok', (_req, res) => void res.json({ ok: true }));
    app.use('/api/agent', leads);
    app.use('/api', apiNotFoundOrMethodNotAllowed(app));
    // mountFrontend (produção): fallback SPA registrado por último, casa com qualquer caminho.
    app.get('/{*splat}', (_req, res) => void res.send('spa'));
    const get = await call(app, 'GET', '/api/agent/run');
    expect(get.status).toBe(405);
    expect(get.allow).toBe('POST, OPTIONS');
    expect((await call(app, 'GET', '/api/agent/ok')).status).toBe(200);
    expect((await call(app, 'GET', '/api/inexistente')).status).toBe(404);
    expect((await call(app, 'GET', '/pagina-spa')).status).toBe(200);
  });

  it('rota real registrada direto no app (ex.: /api/webhooks/x) continua contando', async () => {
    const app = express();
    app.post('/api/webhooks/x', (_req, res) => void res.json({ ok: true }));
    app.get('/{*splat}', (_req, res) => void res.send('spa'));
    app.use('/api', apiNotFoundOrMethodNotAllowed(app));
    const r = await call(app, 'QUERY', '/api/webhooks/x');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('POST, OPTIONS');
  });

  it('OPTIONS (preflight) nunca vira 405', async () => {
    const r = await call(buildApp(), 'OPTIONS', '/api/leads/abc');
    expect(r.status).not.toBe(405);
  });
});

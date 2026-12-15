import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { sendProblem } from '../../middlewares/errorHandler.js';
import { apiNotFoundOrMethodNotAllowed } from '../methodNotAllowed.js';

/**
 * Fallback final de `/api` (spec 22-404-json + requisitos do dono de bootstrap):
 * um único dono do 404/405, envelope RFC 7807 com requestId, instance sem query,
 * OPTIONS/preflight não capturado, HEAD desconhecido não vira 200 HTML e rota
 * montada antes (webhook) continua respondendo.
 */
function buildApp() {
  const app = express();
  app.use((req, res, next) => {
    (req as { observability?: { requestId: string } }).observability = { requestId: 'req-test-1' };
    res.setHeader('x-request-id', 'req-test-1');
    next();
  });
  // Webhook montado antes do guard (como em src/bootstrap/webhooks.ts).
  app.post('/api/integrations/stripe/webhook/:connectionId', (_req, res) => {
    res.status(200).json({ received: true });
  });
  app.get('/api/known', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use('/api', apiNotFoundOrMethodNotAllowed(app));
  // Fallback SPA simulado: nunca deve responder por /api/*.
  app.get('/{*splat}', (_req, res) => {
    res.status(200).type('html').send('<html>spa</html>');
  });
  return app;
}

describe('apiNotFoundOrMethodNotAllowed', () => {
  it('GET desconhecido em /api → 404 JSON RFC 7807, instance sem query', async () => {
    const res = await request(buildApp()).get('/api/nao-existe?token=segredo');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).toMatchObject({
      success: false,
      error: 'Not found',
      code: 'NOT_FOUND',
      status: 404,
      title: 'Not found',
      detail: 'Not found',
      instance: '/api/nao-existe',
      requestId: 'req-test-1',
      retryable: false,
    });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
  });

  it.each(['post', 'put', 'delete'] as const)(
    '%s desconhecido em /api → mesmo 404 JSON',
    async (method) => {
      const res = await request(buildApp())[method]('/api/nao-existe');
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    },
  );

  it('rota conhecida não é sombreada', async () => {
    const res = await request(buildApp()).get('/api/known');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('webhook montado antes do guard continua respondendo', async () => {
    const res = await request(buildApp()).post('/api/integrations/stripe/webhook/abc');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
  });

  it('método errado em caminho conhecido → 405 + Allow, envelope RFC 7807', async () => {
    const res = await request(buildApp()).delete('/api/known');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toContain('GET');
    expect(res.body).toMatchObject({
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      status: 405,
      instance: '/api/known',
      requestId: 'req-test-1',
    });
  });

  it('OPTIONS/preflight não é capturado pelo guard', async () => {
    const res = await request(buildApp()).options('/api/known');
    // Sem handler de OPTIONS montado, o Express responde automaticamente (200 + Allow);
    // o ponto do teste é não ser 404/405 do guard.
    expect(res.status).not.toBe(404);
    expect(res.status).not.toBe(405);
  });

  it('HEAD desconhecido em /api → 404, nunca 200 HTML da SPA', async () => {
    const res = await request(buildApp()).head('/api/nao-existe');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('path fora de /api não é capturado (fallback SPA responde)', async () => {
    const res = await request(buildApp()).get('/alguma-pagina');
    expect(res.status).toBe(200);
    expect(res.text).toContain('spa');
  });

  it('sendProblem 500 (auth) emite envelope INTERNAL_ERROR retryable', async () => {
    const app = express();
    app.use((req, res) => sendProblem(req, res, 500, 'Erro interno no servidor'));
    const res = await request(app).get('/api/auth/sign-in?token=segredo');
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      success: false,
      code: 'INTERNAL_ERROR',
      status: 500,
      retryable: true,
      instance: '/api/auth/sign-in',
    });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
  });
  it.each([
    [400, 'VALIDATION_ERROR', false],
    [401, 'UNAUTHORIZED', false],
    [403, 'FORBIDDEN', false],
    [409, 'CONFLICT', false],
    [422, 'UNPROCESSABLE_ENTITY', false],
    [429, 'RATE_LIMITED', true],
    [502, 'BAD_GATEWAY', true],
    [503, 'SERVICE_UNAVAILABLE', true],
  ] as const)('sendProblem %i emite envelope %s retryable=%s', async (status, code, retryable) => {
    const app = express();
    app.use((req, res) => sendProblem(req, res, status, 'erro sintético'));
    const res = await request(app).get('/api/x');
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ success: false, code, status, retryable, instance: '/api/x' });
  });
});

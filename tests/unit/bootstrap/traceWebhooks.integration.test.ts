/**
 * Integração com a ORDEM REAL de montagem (mountPreJsonWebhooks + mountFeatureRoutes, sem router
 * isolado): TRACE nos 5 webhooks deve ser 405 + Allow antes do gate de auth (ST204, PR #567).
 */
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { mountFeatureRoutes } from '../../../src/bootstrap/routes.js';
import { mountPreJsonWebhooks } from '../../../src/bootstrap/webhooks.js';

let server: http.Server | undefined;
afterEach(() => server?.close());

function call(method: string, path: string) {
  const app = express();
  mountPreJsonWebhooks(app as never);
  app.use(express.json());
  mountFeatureRoutes(app as never);
  return new Promise<{ status: number; allow?: string; body: string }>((resolve, reject) => {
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
  });
}

const WEBHOOKS = [
  '/api/integrations/stripe/webhook/conn1',
  '/api/integrations/bitrix/webhook/conn1',
  '/api/integrations/chatwoot/webhook',
  '/api/integrations/3cx/webhook',
  '/api/webhooks/voice-result',
];

describe('TRACE/QUERY nos webhooks (app com a ordem real de montagem)', () => {
  it.each(WEBHOOKS)('TRACE %s → 405 com Allow (não 401)', async (path) => {
    const r = await call('TRACE', path);
    expect(r.status).toBe(405);
    expect(r.allow).toContain('POST');
  });

  it.each(WEBHOOKS)('QUERY %s → 405 com Allow', async (path) => {
    const r = await call('QUERY', path);
    expect(r.status).toBe(405);
  });

  it('caminho NÃO declarado sob o prefixo (stripe/webhook sem connectionId) segue ao gate de auth', async () => {
    const r = await call('TRACE', '/api/integrations/stripe/webhook');
    expect(r.status).toBe(401);
  });
});

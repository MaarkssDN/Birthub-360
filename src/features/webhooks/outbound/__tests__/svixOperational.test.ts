import express from 'express';
import rateLimit from 'express-rate-limit';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOperationalWebhookRouter } from '../operationalWebhook.js';
import { signPayload } from '../verify.js';

const SECRET = `whsec_${Buffer.from('segredo-operacional-sintetico-32').toString('base64')}`;

let server: Server;
let base: string;
const handler = vi.fn();

beforeAll(async () => {
  const app = express();
  app.use(
    '/op',
    express.text({ type: '*/*' }),
    createOperationalWebhookRouter({
      secret: SECRET,
      handler,
    }),
  );
  app.use(
    '/off',
    express.text({ type: '*/*' }),
    createOperationalWebhookRouter({
      secret: undefined,
      handler,
    }),
  );
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(() => server.close());

function signedPost(path: string, body: string, id = 'msg_op_1') {
  const ts = Math.floor(Date.now() / 1000);
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': String(ts),
      'webhook-signature': signPayload(SECRET, id, ts, body),
    },
    body,
  });
}

describe('operational webhook do Svix', () => {
  it('aceita evento assinado conhecido e chama o handler uma vez', async () => {
    const body = JSON.stringify({
      type: 'endpoint.disabled',
      data: { endpointId: 'ep-1', appId: 'bh360-org-org-a' },
    });
    const first = await signedPost('/op', body);
    expect(first.status).toBe(200);
    const replay = await signedPost('/op', body);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ duplicate: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'endpoint.disabled' }));
  });

  it('rejeita assinatura inválida com 401', async () => {
    const res = await fetch(`${base}/op`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'webhook-id': 'msg_op_2',
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,assinatura-errada',
      },
      body: JSON.stringify({ type: 'endpoint.disabled', data: {} }),
    });
    expect(res.status).toBe(401);
  });

  it('sem segredo configurado responde 503 (fail-closed)', async () => {
    const res = await signedPost('/off', JSON.stringify({ type: 'endpoint.disabled' }), 'msg_op_3');
    expect(res.status).toBe(503);
  });

  it('aplica rate limiting por IP (CodeQL missing-rate-limiting)', async () => {
    const app = express();
    app.use(
      '/limited',
      express.text({ type: '*/*' }),
      createOperationalWebhookRouter({
        secret: SECRET,
        handler,
        limiter: rateLimit({ windowMs: 60_000, max: 1, legacyHeaders: false }),
      }),
    );
    const limited = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => limited.once('listening', resolve));
    try {
      const address = limited.address();
      const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/limited`;
      const body = JSON.stringify({ type: 'endpoint.disabled', data: {} });
      const post = (id: string) => {
        const ts = Math.floor(Date.now() / 1000);
        return fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'webhook-id': id,
            'webhook-timestamp': String(ts),
            'webhook-signature': signPayload(SECRET, id, ts, body),
          },
          body,
        });
      };
      expect((await post('msg_op_rl_1')).status).toBe(200);
      expect((await post('msg_op_rl_2')).status).toBe(429);
    } finally {
      limited.close();
    }
  });
});

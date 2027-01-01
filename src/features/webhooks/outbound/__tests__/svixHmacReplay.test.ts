import { describe, expect, it, vi } from 'vitest';
import { SvixClient } from '../svixClient.js';
import {
  ReplayGuard,
  signPayload,
  verifyWebhook,
  WebhookVerificationError,
} from '../verify.js';

// Segredo sintético de teste (nunca um segredo real).
const SECRET = `whsec_${Buffer.from('segredo-sintetico-de-teste-32b!!').toString('base64')}`;
const NOW = 1_766_000_000;
const PAYLOAD = JSON.stringify({ id: 'evt-1', type: 'deal.won', dealId: 'deal-1' });

function headersFor(payload = PAYLOAD, timestamp = NOW, secret = SECRET) {
  return {
    'webhook-id': 'msg_sintetica_1',
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signPayload(secret, 'msg_sintetica_1', timestamp, payload),
  };
}

describe('prova HMAC sintética (Standard Webhooks)', () => {
  it('aceita assinatura válida dentro da janela', () => {
    expect(() =>
      verifyWebhook(SECRET, headersFor(), PAYLOAD, { nowSeconds: NOW + 60 }),
    ).not.toThrow();
  });

  it('rejeita payload adulterado', () => {
    expect(() =>
      verifyWebhook(SECRET, headersFor(), `${PAYLOAD} `, { nowSeconds: NOW }),
    ).toThrow(WebhookVerificationError);
  });

  it('rejeita segredo errado e timestamp fora da janela (replay antigo)', () => {
    const wrong = `whsec_${Buffer.from('outro-segredo-sintetico-32-bytes').toString('base64')}`;
    expect(() =>
      verifyWebhook(SECRET, headersFor(PAYLOAD, NOW, wrong), PAYLOAD, { nowSeconds: NOW }),
    ).toThrow(WebhookVerificationError);
    expect(() =>
      verifyWebhook(SECRET, headersFor(), PAYLOAD, { nowSeconds: NOW + 301 }),
    ).toThrow(/janela/);
  });

  it('aceita rotação: header com assinatura antiga e nova', () => {
    const old = signPayload(
      `whsec_${Buffer.from('segredo-antigo-sintetico-32-byte').toString('base64')}`,
      'msg_sintetica_1',
      NOW,
      PAYLOAD,
    );
    const headers = headersFor();
    headers['webhook-signature'] = `${old} ${headers['webhook-signature']}`;
    expect(() => verifyWebhook(SECRET, headers, PAYLOAD, { nowSeconds: NOW })).not.toThrow();
  });
});

describe('prova de replay sintética', () => {
  it('mesmo webhook-id processa uma vez; resend não duplica efeito', async () => {
    const guard = new ReplayGuard();
    const processed: string[] = [];
    const receive = (headers: ReturnType<typeof headersFor>) => {
      verifyWebhook(SECRET, headers, PAYLOAD, { nowSeconds: NOW });
      if (guard.claim(headers['webhook-id'])) processed.push(headers['webhook-id']);
    };
    receive(headersFor()); // entrega original
    receive(headersFor()); // retry do Svix
    expect(processed).toEqual(['msg_sintetica_1']);

    // Resend pelo BFF/cliente chama a rota certa do Svix (fetch falso).
    const fetchFn = vi.fn(async () => new Response('{}', { status: 202 }));
    const client = new SvixClient({
      baseUrl: 'http://127.0.0.1:8071',
      authToken: 'jwt-sintetico',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.resendMessage('org-a', 'msg_sintetica_1');
    expect(String(fetchFn.mock.calls[0][0])).toContain(
      '/api/v1/app/bh360-org-org-a/msg/msg_sintetica_1/resend',
    );
    receive(headersFor()); // replay após resend: efeito continua único
    expect(processed).toEqual(['msg_sintetica_1']);
  });
});

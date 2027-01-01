import { describe, expect, it, vi } from 'vitest';
import {
  EvolutionApiClient,
  EvolutionApiError,
  evolutionClientFromEnv,
  evolutionInstanceName,
  isEvolutionTransportEnabled,
  organizationIdFromEvolutionInstance,
} from '../evolution.client.js';

/**
 * Contrato do cliente HTTP da Evolution API 2.3.8 com fetch mockado — nenhuma chamada real,
 * nenhum número/QR real. Dados 100% sintéticos.
 */

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function clientWith(fetchFn: typeof fetch, timeoutMs = 15_000) {
  return new EvolutionApiClient({
    baseUrl: 'http://evolution-api:8080/',
    apiKey: 'test-api-key',
    fetchFn,
    timeoutMs,
  });
}

describe('evolution.client', () => {
  it('createInstance envia apikey, integração Baileys e webhook com segredo em header', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(201, { instance: { instanceName: 'bh-org-1' } }),
    );
    const client = clientWith(fetchFn as unknown as typeof fetch);

    const result = await client.createInstance('bh-org-1', {
      url: 'http://app:3005/api/whatsapp/evolution/webhook',
      secret: 'webhook-secret',
    });

    expect(result).toEqual({ created: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://evolution-api:8080/instance/create');
    expect((init.headers as Record<string, string>).apikey).toBe('test-api-key');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ instanceName: 'bh-org-1', integration: 'WHATSAPP-BAILEYS' });
    expect(body.webhook.headers).toEqual({ 'x-evolution-webhook-secret': 'webhook-secret' });
    expect(body.webhook.events).toEqual(['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED']);
  });

  it('setWebhook reaplica webhook em instância existente (rotação de segredo)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(201, { webhook: { enabled: true } }));
    const client = clientWith(fetchFn as unknown as typeof fetch);

    await client.setWebhook('bh-org-1', {
      url: 'http://app:3005/api/whatsapp/evolution/webhook',
      secret: 'rotated-secret',
    });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://evolution-api:8080/webhook/set/bh-org-1');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body.webhook).toMatchObject({
      enabled: true,
      url: 'http://app:3005/api/whatsapp/evolution/webhook',
      byEvents: false,
      base64: false,
    });
    expect(body.webhook.headers).toEqual({ 'x-evolution-webhook-secret': 'rotated-secret' });
    expect(body.webhook.events).toEqual(['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED']);
  });

  it.each([403, 409])(
    'createInstance trata HTTP %s (já existe) como created=false',
    async (status) => {
      const fetchFn = vi.fn(async () => jsonResponse(status, { error: 'already exists' }));
      const client = clientWith(fetchFn as unknown as typeof fetch);
      await expect(client.createInstance('bh-org-1')).resolves.toEqual({ created: false });
    },
  );

  it('connect normaliza QR base64 e pairing code', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, { base64: 'data:image/png;base64,AAA', pairingCode: '1234-5678' }),
    );
    const client = clientWith(fetchFn as unknown as typeof fetch);
    await expect(client.connect('bh-org-1')).resolves.toEqual({
      qr: 'data:image/png;base64,AAA',
      pairingCode: '1234-5678',
    });
  });

  it('connectionState normaliza open/connecting/close e rejeita estado desconhecido', async () => {
    const ok = clientWith(
      vi.fn(async () =>
        jsonResponse(200, { instance: { state: 'open' } }),
      ) as unknown as typeof fetch,
    );
    await expect(ok.connectionState('bh-org-1')).resolves.toBe('open');

    const bad = clientWith(
      vi.fn(async () =>
        jsonResponse(200, { instance: { state: 'banana' } }),
      ) as unknown as typeof fetch,
    );
    await expect(bad.connectionState('bh-org-1')).rejects.toMatchObject({
      name: 'EvolutionApiError',
      status: 502,
      code: 'EVOLUTION_INVALID_RESPONSE',
    });
  });

  it('whatsappNumbers mapeia exists/jid e rejeita resposta não-array', async () => {
    const client = clientWith(
      vi.fn(async () =>
        jsonResponse(200, [
          { number: '5511900000000', exists: true, jid: '5511900000000@s.whatsapp.net' },
        ]),
      ) as unknown as typeof fetch,
    );
    await expect(client.whatsappNumbers('bh-org-1', ['5511900000000'])).resolves.toEqual([
      { number: '5511900000000', exists: true, jid: '5511900000000@s.whatsapp.net' },
    ]);

    const bad = clientWith(
      vi.fn(async () => jsonResponse(200, { nope: true })) as unknown as typeof fetch,
    );
    await expect(bad.whatsappNumbers('bh-org-1', ['5511900000000'])).rejects.toBeInstanceOf(
      EvolutionApiError,
    );
  });

  it('sendText devolve messageId de key.id; sem key.id é falha, não sucesso', async () => {
    const ok = clientWith(
      vi.fn(async () => jsonResponse(201, { key: { id: 'MSG-1' } })) as unknown as typeof fetch,
    );
    await expect(ok.sendText('bh-org-1', '5511900000000', 'oi')).resolves.toEqual({
      messageId: 'MSG-1',
    });

    const semProva = clientWith(
      vi.fn(async () => jsonResponse(201, { status: 'PENDING' })) as unknown as typeof fetch,
    );
    await expect(semProva.sendText('bh-org-1', '5511900000000', 'oi')).rejects.toMatchObject({
      status: 502,
      code: 'EVOLUTION_INVALID_RESPONSE',
    });
  });

  it('erro HTTP propaga status/código seguro sem ecoar corpo com PII', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(401, { error: 'unauthorized for 5511900000000 with key test-api-key' }),
    );
    const client = clientWith(fetchFn as unknown as typeof fetch);
    const err = await client.sendText('bh-org-1', '5511900000000', 'oi').catch((e) => e);
    expect(err).toBeInstanceOf(EvolutionApiError);
    expect(err.status).toBe(401);
    expect(err.message).not.toContain('5511900000000');
    expect(err.message).not.toContain('test-api-key');
    expect(err.code).toBe('EVOLUTION_HTTP_ERROR');
  });

  it('timeout vira EvolutionApiError 502 EVOLUTION_TIMEOUT', async () => {
    const fetchFn = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );
    const client = clientWith(fetchFn as unknown as typeof fetch, 10);
    await expect(client.connectionState('bh-org-1')).rejects.toMatchObject({
      status: 502,
      code: 'EVOLUTION_TIMEOUT',
    });
  });

  it('logout e deleteInstance usam DELETE nos endpoints certos', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { ok: true }));
    const client = clientWith(fetchFn as unknown as typeof fetch);
    await client.logout('bh-org-1');
    await client.deleteInstance('bh-org-1');
    const calls = fetchFn.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0][0]).toBe('http://evolution-api:8080/instance/logout/bh-org-1');
    expect(calls[0][1].method).toBe('DELETE');
    expect(calls[1][0]).toBe('http://evolution-api:8080/instance/delete/bh-org-1');
    expect(calls[1][1].method).toBe('DELETE');
  });

  it('nome de instância é bh-<organizationId> e o inverso rejeita fora do padrão', () => {
    expect(evolutionInstanceName('org-123')).toBe('bh-org-123');
    expect(organizationIdFromEvolutionInstance('bh-org-123')).toBe('org-123');
    expect(organizationIdFromEvolutionInstance('outra-coisa')).toBeNull();
    expect(organizationIdFromEvolutionInstance('bh-')).toBeNull();
    expect(organizationIdFromEvolutionInstance(42)).toBeNull();
    expect(organizationIdFromEvolutionInstance(undefined)).toBeNull();
  });

  it('createInstance propaga erro que não é "já existe" (500 não vira created=false)', async () => {
    const client = clientWith(
      vi.fn(async () => jsonResponse(500, { error: 'boom' })) as unknown as typeof fetch,
    );
    await expect(client.createInstance('bh-org-1')).rejects.toMatchObject({
      name: 'EvolutionApiError',
      status: 500,
    });
  });

  it('sendPresence posta composing no endpoint da instância', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(201, { ok: true }));
    const client = clientWith(fetchFn as unknown as typeof fetch);
    await client.sendPresence('bh-org-1', '5511900000000');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://evolution-api:8080/chat/sendPresence/bh-org-1');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      number: '5511900000000',
      presence: 'composing',
    });
  });

  it('evolutionClientFromEnv: null sem URL/chave, cliente com ambas; flag só com evolution', () => {
    const saved = { ...process.env };
    try {
      delete process.env.EVOLUTION_API_URL;
      delete process.env.EVOLUTION_API_KEY;
      expect(evolutionClientFromEnv()).toBeNull();
      process.env.EVOLUTION_API_URL = 'http://evolution-api:8080';
      expect(evolutionClientFromEnv()).toBeNull();
      process.env.EVOLUTION_API_KEY = 'test-api-key';
      expect(evolutionClientFromEnv()).toBeInstanceOf(EvolutionApiClient);

      delete process.env.WHATSAPP_TRANSPORT;
      expect(isEvolutionTransportEnabled()).toBe(false);
      process.env.WHATSAPP_TRANSPORT = 'baileys';
      expect(isEvolutionTransportEnabled()).toBe(false);
      process.env.WHATSAPP_TRANSPORT = ' Evolution ';
      expect(isEvolutionTransportEnabled()).toBe(true);
    } finally {
      process.env = saved;
    }
  });
});

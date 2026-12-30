import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FcmSender, loadFcmConfigFromEnv } from './fcmSender.js';

// Chave sintética gerada no teste — nenhum segredo real, nenhum envio real:
// o fetch é injetado e as respostas são fixtures do contrato FCM HTTP v1.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = {
  projectId: 'birthhub-sintetico',
  clientEmail: 'push@birthhub-sintetico.iam.gserviceaccount.com',
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const input = {
  deviceToken: 'token-sintetico-do-aparelho',
  title: 'BirthHub 360',
  body: 'Você tem uma nova notificação no BirthHub 360.',
  data: { deepLink: 'birthhub360://leads', notificationId: 'n-1' },
  collapseKey: 'n-1',
  ttlSeconds: 3600,
  priority: 'high' as const,
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('FcmSender (OP-005 — caminho real, sem simulação)', () => {
  it('sem configuração devolve provider_not_configured e não chama a rede', async () => {
    const fetchFn = vi.fn();
    const sender = new FcmSender(null, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toEqual({
      delivered: false,
      state: 'provider_not_configured',
      providerCode: 'NO_CONFIG',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('envio real: OAuth JWT-bearer + messages:send, delivered só com name do FCM', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'oauth-sintetico', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { name: 'projects/birthhub-sintetico/messages/123' }),
      );
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toEqual({
      delivered: true,
      messageId: 'projects/birthhub-sintetico/messages/123',
    });
    const [oauthUrl, oauthInit] = fetchFn.mock.calls[0];
    expect(oauthUrl).toBe('https://oauth2.googleapis.com/token');
    expect(String(oauthInit.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth');
    const [fcmUrl, fcmInit] = fetchFn.mock.calls[1];
    expect(fcmUrl).toBe('https://fcm.googleapis.com/v1/projects/birthhub-sintetico/messages:send');
    expect(fcmInit.headers.authorization).toBe('Bearer oauth-sintetico');
    const payload = JSON.parse(String(fcmInit.body));
    expect(payload.message.token).toBe('token-sintetico-do-aparelho');
    expect(payload.message.android).toEqual({
      priority: 'HIGH',
      ttl: '3600s',
      collapse_key: 'n-1',
    });
    expect(payload.message.data.deepLink).toBe('birthhub360://leads');
  });

  it('reaproveita o access token em cache no segundo envio', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'oauth-sintetico', expires_in: 3600 }),
      )
      .mockResolvedValue(jsonResponse(200, { name: 'projects/p/messages/1' }));
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await sender.send(input);
    await sender.send(input);
    const oauthCalls = fetchFn.mock.calls.filter(([url]) => String(url).includes('oauth2'));
    expect(oauthCalls).toHaveLength(1);
  });

  it('UNREGISTERED vira invalid_token (podar aparelho), sem afirmar entrega', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'oauth-sintetico', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        jsonResponse(404, {
          error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] },
        }),
      );
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toEqual({
      delivered: false,
      state: 'invalid_token',
      providerCode: 'UNREGISTERED',
      httpStatus: 404,
    });
  });

  it('UNAVAILABLE/503 vira retryable_error; falha de rede também, sem vazar token', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'oauth-sintetico', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(jsonResponse(503, { error: { status: 'UNAVAILABLE' } }));
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toMatchObject({
      delivered: false,
      state: 'retryable_error',
      providerCode: 'UNAVAILABLE',
    });

    const offline = new FcmSender(
      config,
      vi.fn().mockRejectedValue(new Error('rede fora')) as unknown as typeof fetch,
    );
    const result = await offline.send(input);
    expect(result).toEqual({
      delivered: false,
      state: 'retryable_error',
      providerCode: 'NETWORK_ERROR',
    });
    expect(JSON.stringify(result)).not.toContain('token-sintetico');
  });

  it('loadFcmConfigFromEnv exige os três campos e desescapa a chave', () => {
    expect(loadFcmConfigFromEnv({})).toBeNull();
    expect(loadFcmConfigFromEnv({ FCM_PROJECT_ID: 'p' })).toBeNull();
    const loaded = loadFcmConfigFromEnv({
      FCM_PROJECT_ID: 'p',
      FCM_CLIENT_EMAIL: 'a@b.iam.gserviceaccount.com',
      FCM_PRIVATE_KEY: 'linha1\\nlinha2',
    });
    expect(loaded?.projectId).toBe('p');
    expect(loaded?.privateKey).toBe('linha1\nlinha2');
  });
});

describe('FcmSender — bordas de configuração/OAuth (OP-005)', () => {
  it('fromEnv sem env fica não configurado; configured reflete a config', () => {
    const original = { ...process.env };
    delete process.env.FCM_PROJECT_ID;
    delete process.env.FCM_CLIENT_EMAIL;
    delete process.env.FCM_PRIVATE_KEY;
    try {
      expect(FcmSender.fromEnv().configured).toBe(false);
    } finally {
      process.env = original;
    }
    expect(new FcmSender(config).configured).toBe(true);
    expect(new FcmSender(null).configured).toBe(false);
  });

  it('OAuth recusado vira retryable_error sem chamar messages:send', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(jsonResponse(401, { error: 'invalid_grant' }));
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toEqual({
      delivered: false,
      state: 'retryable_error',
      providerCode: 'NETWORK_ERROR',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('200 sem name não afirma entrega: fatal_error NO_MESSAGE_ID', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'oauth-sintetico', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(jsonResponse(200, {}));
    const sender = new FcmSender(config, fetchFn as unknown as typeof fetch);
    await expect(sender.send(input)).resolves.toEqual({
      delivered: false,
      state: 'fatal_error',
      providerCode: 'NO_MESSAGE_ID',
      httpStatus: 200,
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  HubSpotOAuthClient,
  HubSpotOAuthError,
  InMemoryHubSpotOAuthStateStore,
  isHubSpotAccessTokenExpiring,
  redactHubSpotOAuthSecrets,
  type HubSpotOAuthConfig,
} from './hubspot-oauth.js';

// Fixtures sintéticas — nenhum segredo real, nenhuma rede real.
const FAKE_SECRET = 'fake-client-secret-fixture';
const FAKE_CODE = 'fake-auth-code-fixture';
const FAKE_ACCESS = 'fake-access-token-fixture';
const FAKE_REFRESH = 'fake-refresh-token-fixture';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function makeClient(overrides: Partial<HubSpotOAuthConfig> = {}) {
  const fetchFn = vi.fn();
  const store = new InMemoryHubSpotOAuthStateStore();
  let now = 1_700_000_000_000;
  const client = new HubSpotOAuthClient({
    clientId: 'fake-client-id',
    clientSecretProvider: async () => FAKE_SECRET,
    redirectUri: 'https://app.exemplo.com/integracoes/hubspot/callback',
    stateStore: store,
    fetchFn: fetchFn as unknown as typeof fetch,
    nowMs: () => now,
    ...overrides,
  });
  return { client, fetchFn, store, advance: (ms: number) => { now += ms; } };
}

async function authorize(client: HubSpotOAuthClient, tenantId = 'tenant-1') {
  const { url } = await client.buildAuthorizationUrl({ tenantId, actorId: 'user-1' });
  const parsed = new URL(url);
  return { url, parsed, state: parsed.searchParams.get('state') ?? '' };
}

describe('HubSpotOAuthClient — autorização', () => {
  it('monta URL com client_id, redirect_uri, escopos de leitura e state forte', async () => {
    const { client, store } = makeClient();
    const { parsed, state } = await authorize(client);
    expect(parsed.origin + parsed.pathname).toBe('https://app.hubspot.com/oauth/authorize');
    expect(parsed.searchParams.get('client_id')).toBe('fake-client-id');
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://app.exemplo.com/integracoes/hubspot/callback');
    expect(parsed.searchParams.get('scope')).toContain('crm.objects.deals.read');
    expect(parsed.searchParams.get('scope')).not.toContain('.write');
    expect(state.length).toBeGreaterThanOrEqual(40); // 32 bytes em base64url
    expect(store.size).toBe(1);
    // Sem PKCE: HubSpot é cliente confidencial; nenhum code_challenge é enviado.
    expect(parsed.searchParams.has('code_challenge')).toBe(false);
  });

  it('recusa redirect_uri http fora de localhost e com credencial embutida', () => {
    expect(() => makeClient({ redirectUri: 'http://app.exemplo.com/cb' })).toThrowError(HubSpotOAuthError);
    expect(() => makeClient({ redirectUri: 'https://user:pass@app.exemplo.com/cb' })).toThrowError(HubSpotOAuthError);
    expect(() => makeClient({ redirectUri: 'http://localhost:3000/cb' })).not.toThrow();
  });

  it('recusa escopo de escrita sem opt-in explícito (leitura primeiro)', () => {
    expect(() => makeClient({ scopes: ['oauth', 'crm.objects.deals.write'] })).toThrowError(/escrita/);
    expect(() =>
      makeClient({ scopes: ['oauth', 'crm.objects.deals.write'], allowWriteScopes: true }),
    ).not.toThrow();
  });
});

describe('HubSpotOAuthClient — callback', () => {
  it('troca código por tokens e devolve CrmAuthConfig oauth2 com expiração', async () => {
    const { client, fetchFn } = makeClient();
    const { state } = await authorize(client);
    fetchFn.mockResolvedValueOnce(
      jsonResponse(200, {
        access_token: FAKE_ACCESS,
        refresh_token: FAKE_REFRESH,
        expires_in: 1800,
        token_type: 'bearer',
        hub_id: 12345,
      }),
    );
    const tokens = await client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state });
    expect(tokens.auth).toEqual({
      type: 'oauth2',
      accessToken: FAKE_ACCESS,
      refreshToken: FAKE_REFRESH,
      expiresAt: new Date(1_700_000_000_000 + 1800_000).toISOString(),
    });
    expect(tokens.hubId).toBe(12345);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.hubapi.com/oauth/v1/token');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe(FAKE_CODE);
    expect(body.get('redirect_uri')).toBe('https://app.exemplo.com/integracoes/hubspot/callback');
    expect(body.get('client_secret')).toBe(FAKE_SECRET);
  });

  it('state é de uso único: replay é recusado sem falar com o provedor', async () => {
    const { client, fetchFn } = makeClient();
    const { state } = await authorize(client);
    fetchFn.mockResolvedValueOnce(jsonResponse(200, { access_token: FAKE_ACCESS, expires_in: 1800 }));
    await client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state });
    await expect(client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state })).rejects.toMatchObject({
      code: 'STATE_INVALID',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('state de outro tenant, expirado ou ausente é recusado antes da troca', async () => {
    const a = makeClient();
    const { state } = await authorize(a.client, 'tenant-1');
    await expect(a.client.handleCallback({ tenantId: 'tenant-2', code: FAKE_CODE, state })).rejects.toMatchObject({
      code: 'STATE_TENANT_MISMATCH',
    });
    expect(a.fetchFn).not.toHaveBeenCalled();

    const b = makeClient();
    const second = await authorize(b.client);
    b.advance(11 * 60 * 1000);
    await expect(
      b.client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state: second.state }),
    ).rejects.toMatchObject({ code: 'STATE_EXPIRED' });

    await expect(b.client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE })).rejects.toMatchObject({
      code: 'STATE_INVALID',
    });
  });

  it('consentimento negado e código ausente viram erro tipado sem vazar valor', async () => {
    const { client, fetchFn } = makeClient();
    await expect(
      client.handleCallback({ tenantId: 'tenant-1', error: 'access_denied', state: 'x' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_DENIED' });
    const { state } = await authorize(client);
    await expect(client.handleCallback({ tenantId: 'tenant-1', state })).rejects.toMatchObject({
      code: 'CODE_MISSING',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('falha na troca: erro tipado com status, sem segredo/código na mensagem', async () => {
    const { client, fetchFn } = makeClient();
    const { state } = await authorize(client);
    fetchFn.mockResolvedValueOnce(jsonResponse(400, { message: `bad code ${FAKE_CODE} secret ${FAKE_SECRET}` }));
    const err = await client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state }).catch((e) => e);
    expect(err).toBeInstanceOf(HubSpotOAuthError);
    expect(err.code).toBe('TOKEN_EXCHANGE_FAILED');
    expect(err.httpStatus).toBe(400);
    expect(err.message).not.toContain(FAKE_CODE);
    expect(err.message).not.toContain(FAKE_SECRET);
  });

  it('resposta sem access_token/expires_in é INVALID_RESPONSE', async () => {
    const { client, fetchFn } = makeClient();
    const { state } = await authorize(client);
    fetchFn.mockResolvedValueOnce(jsonResponse(200, { token_type: 'bearer' }));
    await expect(client.handleCallback({ tenantId: 'tenant-1', code: FAKE_CODE, state })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('HubSpotOAuthClient — refresh, revogação e token-info', () => {
  it('refresh é single-flight: chamadas concorrentes = 1 requisição', async () => {
    const { client, fetchFn } = makeClient();
    fetchFn.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () => resolve(jsonResponse(200, { access_token: 'novo-access', refresh_token: 'novo-refresh', expires_in: 1800 })),
            10,
          ),
        ),
    );
    const [r1, r2, r3] = await Promise.all([
      client.refreshAccessToken(FAKE_REFRESH),
      client.refreshAccessToken(FAKE_REFRESH),
      client.refreshAccessToken(FAKE_REFRESH),
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(r1.auth.accessToken).toBe('novo-access');
    expect(r2).toBe(r1);
    expect(r3).toBe(r1);
    const body = new URLSearchParams((fetchFn.mock.calls[0][1] as RequestInit).body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
  });

  it('refresh inválido (400) vira CREDENTIAL_EXPIRED visível', async () => {
    const { client, fetchFn } = makeClient();
    fetchFn.mockResolvedValueOnce(jsonResponse(400, { message: 'invalid refresh token' }));
    await expect(client.refreshAccessToken(FAKE_REFRESH)).rejects.toMatchObject({ code: 'CREDENTIAL_EXPIRED' });
    await expect(client.refreshAccessToken('')).rejects.toMatchObject({ code: 'CREDENTIAL_EXPIRED' });
  });

  it('revoga refresh token (DELETE) e tolera 404', async () => {
    const { client, fetchFn } = makeClient();
    fetchFn.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.revokeRefreshToken(FAKE_REFRESH);
    expect(fetchFn.mock.calls[0][0]).toContain('/oauth/v1/refresh-tokens/');
    expect((fetchFn.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
    fetchFn.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(client.revokeRefreshToken(FAKE_REFRESH)).resolves.toBeUndefined();
  });

  it('token-info devolve hub e escopos concedidos', async () => {
    const { client, fetchFn } = makeClient();
    fetchFn.mockResolvedValueOnce(
      jsonResponse(200, { hub_id: 999, hub_domain: 'empresa.hubspot.com', scopes: ['oauth', 'crm.objects.deals.read'], expires_in: 1700 }),
    );
    const info = await client.fetchTokenInfo(FAKE_ACCESS);
    expect(info).toEqual({ hubId: 999, hubDomain: 'empresa.hubspot.com', scopes: ['oauth', 'crm.objects.deals.read'], expiresInSeconds: 1700 });
  });

  it('falha de rede vira NETWORK sem detalhe sensível', async () => {
    const { client, fetchFn } = makeClient();
    fetchFn.mockRejectedValueOnce(new Error(`connect fail token=${FAKE_ACCESS}`));
    const err = await client.fetchTokenInfo(FAKE_ACCESS).catch((e) => e);
    expect(err.code).toBe('NETWORK');
    expect(err.message).not.toContain(FAKE_ACCESS);
  });
});

describe('helpers', () => {
  it('isHubSpotAccessTokenExpiring respeita margem e ausência', () => {
    const now = 1_700_000_000_000;
    expect(isHubSpotAccessTokenExpiring(new Date(now + 30 * 60_000).toISOString(), now)).toBe(false);
    expect(isHubSpotAccessTokenExpiring(new Date(now + 30_000).toISOString(), now)).toBe(true);
    expect(isHubSpotAccessTokenExpiring(undefined, now)).toBe(true);
    expect(isHubSpotAccessTokenExpiring('lixo', now)).toBe(true);
  });

  it('redação remove segredos de objeto, Bearer e URL', () => {
    const out = redactHubSpotOAuthSecrets({
      access_token: FAKE_ACCESS,
      nested: { client_secret: FAKE_SECRET, ok: 'visível' },
      header: `Bearer ${FAKE_ACCESS}`,
      url: `https://x/cb?code=${FAKE_CODE}&state=abc`,
      path: `https://api.hubapi.com/oauth/v1/access-tokens/${FAKE_ACCESS}`,
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain(FAKE_ACCESS);
    expect(serialized).not.toContain(FAKE_SECRET);
    expect(serialized).not.toContain(FAKE_CODE);
    expect(serialized).toContain('visível');
  });
});

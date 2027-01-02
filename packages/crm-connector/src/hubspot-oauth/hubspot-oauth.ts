// OAuth 2.0 do HubSpot para o conector de CRMs — fluxo seguro, sem credencial
// real neste pacote (50 Atlas, frente 01 + frente 05).
//
// Fatos do provedor (documentação pública do HubSpot):
// - Cliente CONFIDENCIAL: authorization code + client_secret no servidor.
//   O HubSpot NÃO oferece PKCE para este fluxo — enviar code_challenge não é
//   suportado; a proteção contra CSRF/injeção de código é o `state` de uso
//   único, aleatório, com expiração curta e amarrado ao tenant (abaixo).
// - Autorização: GET https://app.hubspot.com/oauth/authorize
//     ?client_id&redirect_uri&scope&state
// - Troca/refresh: POST https://api.hubapi.com/oauth/v1/token
//     (application/x-www-form-urlencoded, grant_type=authorization_code|
//      refresh_token). Access token dura ~30 min (expires_in=1800).
// - Revogação do refresh token: DELETE /oauth/v1/refresh-tokens/{token}.
//
// Regras de segurança implementadas aqui (frente 05 / B-04):
// - Nenhum segredo é lido de ambiente/arquivo/banco por este módulo: o
//   client_secret chega por função injetável (quem chama resolve do cofre),
//   é usado só no corpo do POST e nunca entra em erro/log/retorno.
// - `state`: 256 bits aleatórios; guardamos só o SHA-256 dele, amarrado a
//   tenantId (+actorId opcional), TTL de 10 min, consumo de uso único
//   (anti-replay) com comparação em tempo constante no store em memória.
//   Em produção o store deve ser o banco/Redis do servidor (interface
//   injetável) — o em memória serve para teste/dev de instância única.
// - Escopos somente leitura por padrão (frente 01: leitura primeiro);
//   escopo `.write` é recusado salvo opt-in explícito `allowWriteScopes`.
// - redirect_uri precisa ser https (http só em localhost, para dev) e é o
//   MESMO na autorização e na troca — divergência é recusada pelo provedor.
// - Troca de código NÃO tem retry automático: o código é de uso único e um
//   retry cego pode mascarar replay; falha vira erro tipado visível (B-11).
// - Refresh tem single-flight por refresh token (frente 01 §3.2.5): N
//   chamadas concorrentes geram UMA requisição; refresh inválido vira
//   CREDENTIAL_EXPIRED, nunca falha silenciosa.
// - Erros tipados carregam código + status HTTP, nunca código de autorização,
//   token, client_secret nem corpo bruto do provedor.
// - O resultado devolve `CrmAuthConfig` (oauth2) pronto para a frente 05
//   cifrar e persistir (envelope/AAD) — este módulo não persiste nada.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CrmAuthConfig } from '../types.js';

export const HUBSPOT_AUTHORIZE_URL = 'https://app.hubspot.com/oauth/authorize';
export const HUBSPOT_TOKEN_URL = 'https://api.hubapi.com/oauth/v1/token';
export const HUBSPOT_API_BASE = 'https://api.hubapi.com';

/** Escopos mínimos de leitura para o adapter atual (só `deal` + schema dele). */
export const HUBSPOT_READONLY_SCOPES = [
  'oauth',
  'crm.objects.deals.read',
  'crm.schemas.deals.read',
] as const;

export type HubSpotOAuthErrorCode =
  | 'INVALID_CONFIG'
  | 'STATE_INVALID'
  | 'STATE_EXPIRED'
  | 'STATE_TENANT_MISMATCH'
  | 'PROVIDER_DENIED'
  | 'CODE_MISSING'
  | 'TOKEN_EXCHANGE_FAILED'
  | 'CREDENTIAL_EXPIRED'
  | 'REFRESH_FAILED'
  | 'REVOKE_FAILED'
  | 'INVALID_RESPONSE'
  | 'NETWORK';

export class HubSpotOAuthError extends Error {
  readonly code: HubSpotOAuthErrorCode;
  readonly httpStatus?: number;
  constructor(code: HubSpotOAuthErrorCode, message: string, httpStatus?: number) {
    super(message);
    this.name = 'HubSpotOAuthError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

/** Registro do state — só o hash, nunca o valor em claro. */
export interface HubSpotOAuthStateRecord {
  stateHash: string;
  tenantId: string;
  actorId?: string;
  expiresAtMs: number;
}

/**
 * Store injetável do state. `consume` DEVE ser atômico (ler+apagar numa
 * operação só) para o uso único valer sob concorrência — em produção:
 * DELETE ... RETURNING no Postgres ou GETDEL no Redis.
 */
export interface HubSpotOAuthStateStore {
  save(record: HubSpotOAuthStateRecord): Promise<void>;
  consume(stateHash: string): Promise<HubSpotOAuthStateRecord | null>;
}

/** Store em memória para teste/dev (instância única). Não usar em produção. */
export class InMemoryHubSpotOAuthStateStore implements HubSpotOAuthStateStore {
  private readonly records = new Map<string, HubSpotOAuthStateRecord>();
  async save(record: HubSpotOAuthStateRecord): Promise<void> {
    this.records.set(record.stateHash, record);
  }
  async consume(stateHash: string): Promise<HubSpotOAuthStateRecord | null> {
    // Comparação em tempo constante contra as chaves conhecidas evita vazar
    // por timing quais hashes existem; o delete imediato garante uso único.
    const wanted = Buffer.from(stateHash, 'utf8');
    for (const key of this.records.keys()) {
      const known = Buffer.from(key, 'utf8');
      if (known.length === wanted.length && timingSafeEqual(known, wanted)) {
        const record = this.records.get(key) ?? null;
        this.records.delete(key);
        return record;
      }
    }
    return null;
  }
  get size(): number {
    return this.records.size;
  }
}

export interface HubSpotOAuthConfig {
  clientId: string;
  /** Resolve o client_secret do cofre no instante do uso. Nunca logar. */
  clientSecretProvider: () => Promise<string>;
  redirectUri: string;
  scopes?: readonly string[];
  optionalScopes?: readonly string[];
  /** Default false: escopo de escrita é recusado (leitura primeiro). */
  allowWriteScopes?: boolean;
  stateStore: HubSpotOAuthStateStore;
  fetchFn?: typeof fetch;
  nowMs?: () => number;
  randomBytesFn?: (size: number) => Buffer;
  stateTtlMs?: number;
  timeoutMs?: number;
}

export interface HubSpotOAuthTokens {
  auth: Extract<CrmAuthConfig, { type: 'oauth2' }>;
  tokenType: string;
  expiresInSeconds: number;
  /** Escopos concedidos, quando o provedor os devolve na troca. */
  scopes?: string[];
  hubId?: number;
}

export interface HubSpotTokenInfo {
  hubId?: number;
  hubDomain?: string;
  scopes: string[];
  expiresInSeconds?: number;
}

const SCOPE_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const DEFAULT_STATE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10_000;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function assertRedirectUri(uri: string): void {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new HubSpotOAuthError('INVALID_CONFIG', 'redirectUri inválida.');
  }
  const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    throw new HubSpotOAuthError('INVALID_CONFIG', 'redirectUri precisa ser https (http só em localhost).');
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new HubSpotOAuthError('INVALID_CONFIG', 'redirectUri não pode conter credencial nem fragmento.');
  }
}

function assertScopes(scopes: readonly string[], allowWrite: boolean, label: string): void {
  if (scopes.length === 0) {
    throw new HubSpotOAuthError('INVALID_CONFIG', `${label}: ao menos um escopo é obrigatório.`);
  }
  for (const scope of scopes) {
    if (!SCOPE_PATTERN.test(scope)) {
      throw new HubSpotOAuthError('INVALID_CONFIG', `${label}: escopo com formato inválido.`);
    }
    if (!allowWrite && (scope.endsWith('.write') || scope === 'tickets')) {
      throw new HubSpotOAuthError(
        'INVALID_CONFIG',
        `${label}: escopo de escrita recusado sem allowWriteScopes (leitura primeiro).`,
      );
    }
  }
}

export class HubSpotOAuthClient {
  private readonly config: Required<Omit<HubSpotOAuthConfig, 'optionalScopes'>> & {
    optionalScopes: readonly string[];
  };
  private readonly refreshInFlight = new Map<string, Promise<HubSpotOAuthTokens>>();

  constructor(config: HubSpotOAuthConfig) {
    if (!config.clientId?.trim()) {
      throw new HubSpotOAuthError('INVALID_CONFIG', 'clientId é obrigatório.');
    }
    if (typeof config.clientSecretProvider !== 'function') {
      throw new HubSpotOAuthError('INVALID_CONFIG', 'clientSecretProvider é obrigatório (segredo vem do cofre).');
    }
    if (!config.stateStore) {
      throw new HubSpotOAuthError('INVALID_CONFIG', 'stateStore é obrigatório.');
    }
    assertRedirectUri(config.redirectUri);
    const scopes = config.scopes ?? HUBSPOT_READONLY_SCOPES;
    const optionalScopes = config.optionalScopes ?? [];
    assertScopes(scopes, config.allowWriteScopes ?? false, 'scopes');
    if (optionalScopes.length > 0) assertScopes(optionalScopes, config.allowWriteScopes ?? false, 'optionalScopes');
    this.config = {
      clientId: config.clientId,
      clientSecretProvider: config.clientSecretProvider,
      redirectUri: config.redirectUri,
      scopes,
      optionalScopes,
      allowWriteScopes: config.allowWriteScopes ?? false,
      stateStore: config.stateStore,
      fetchFn: config.fetchFn ?? fetch,
      nowMs: config.nowMs ?? Date.now,
      randomBytesFn: config.randomBytesFn ?? ((size: number) => randomBytes(size)),
      stateTtlMs: config.stateTtlMs ?? DEFAULT_STATE_TTL_MS,
      timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    };
  }

  /**
   * Monta a URL de autorização e registra o state (hash) amarrado ao tenant.
   * Quem chama redireciona o navegador do cliente para `url`; o `state` em
   * claro nunca é persistido nem logado por este módulo.
   */
  async buildAuthorizationUrl(input: { tenantId: string; actorId?: string }): Promise<{ url: string }> {
    if (!input.tenantId?.trim()) {
      throw new HubSpotOAuthError('INVALID_CONFIG', 'tenantId é obrigatório para amarrar o state.');
    }
    const state = this.config.randomBytesFn(32).toString('base64url');
    await this.config.stateStore.save({
      stateHash: sha256Hex(state),
      tenantId: input.tenantId,
      actorId: input.actorId,
      expiresAtMs: this.config.nowMs() + this.config.stateTtlMs,
    });
    const url = new URL(HUBSPOT_AUTHORIZE_URL);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('scope', this.config.scopes.join(' '));
    if (this.config.optionalScopes.length > 0) {
      url.searchParams.set('optional_scope', this.config.optionalScopes.join(' '));
    }
    url.searchParams.set('state', state);
    return { url: url.toString() };
  }

  /**
   * Callback do provedor: valida e consome o state (uso único), confere o
   * tenant da sessão e troca o código por tokens no servidor. Qualquer
   * divergência aborta ANTES de falar com o provedor.
   */
  async handleCallback(input: {
    tenantId: string;
    code?: string | null;
    state?: string | null;
    error?: string | null;
  }): Promise<HubSpotOAuthTokens> {
    if (input.error) {
      // Ex.: usuário negou o consentimento. Não ecoar o valor bruto.
      throw new HubSpotOAuthError('PROVIDER_DENIED', 'O HubSpot retornou erro na autorização (consentimento negado ou inválido).');
    }
    if (!input.state) {
      throw new HubSpotOAuthError('STATE_INVALID', 'Callback sem state — recusado.');
    }
    const record = await this.config.stateStore.consume(sha256Hex(input.state));
    if (!record) {
      throw new HubSpotOAuthError('STATE_INVALID', 'State desconhecido ou já utilizado — recusado (anti-replay).');
    }
    if (record.expiresAtMs <= this.config.nowMs()) {
      throw new HubSpotOAuthError('STATE_EXPIRED', 'State expirado — reinicie a conexão.');
    }
    if (record.tenantId !== input.tenantId) {
      throw new HubSpotOAuthError('STATE_TENANT_MISMATCH', 'State pertence a outro tenant — recusado.');
    }
    if (!input.code) {
      throw new HubSpotOAuthError('CODE_MISSING', 'Callback sem código de autorização.');
    }
    return this.exchangeToken(
      { grant_type: 'authorization_code', code: input.code, redirect_uri: this.config.redirectUri },
      'TOKEN_EXCHANGE_FAILED',
    );
  }

  /**
   * Refresh com single-flight por refresh token: chamadas concorrentes com o
   * mesmo token compartilham uma única requisição (o HubSpot pode rotacionar
   * o refresh token; duas trocas paralelas invalidariam uma delas).
   */
  async refreshAccessToken(refreshToken: string): Promise<HubSpotOAuthTokens> {
    if (!refreshToken) {
      throw new HubSpotOAuthError('CREDENTIAL_EXPIRED', 'Sem refresh token — reconecte o HubSpot.');
    }
    const key = sha256Hex(refreshToken);
    const existing = this.refreshInFlight.get(key);
    if (existing) return existing;
    const pending = this.exchangeToken(
      { grant_type: 'refresh_token', refresh_token: refreshToken },
      'REFRESH_FAILED',
    ).catch((err: unknown) => {
      if (err instanceof HubSpotOAuthError && (err.httpStatus === 400 || err.httpStatus === 401)) {
        throw new HubSpotOAuthError(
          'CREDENTIAL_EXPIRED',
          'Refresh token inválido ou revogado — o cliente precisa reconectar o HubSpot.',
          err.httpStatus,
        );
      }
      throw err;
    });
    this.refreshInFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      this.refreshInFlight.delete(key);
    }
  }

  /** Revoga o refresh token no provedor (kill switch / desligamento, frente 05). */
  async revokeRefreshToken(refreshToken: string): Promise<void> {
    if (!refreshToken) return;
    const res = await this.fetchWithTimeout(
      `${HUBSPOT_API_BASE}/oauth/v1/refresh-tokens/${encodeURIComponent(refreshToken)}`,
      { method: 'DELETE' },
      'REVOKE_FAILED',
    );
    if (!res.ok && res.status !== 404) {
      throw new HubSpotOAuthError('REVOKE_FAILED', `HubSpot respondeu HTTP ${res.status} ao revogar.`, res.status);
    }
  }

  /**
   * Metadados do access token (hub, escopos concedidos) para a checagem de
   * escopo mínimo da frente 05. ATENÇÃO: o token vai no path desta rota do
   * provedor — nunca logar esta URL.
   */
  async fetchTokenInfo(accessToken: string): Promise<HubSpotTokenInfo> {
    const res = await this.fetchWithTimeout(
      `${HUBSPOT_API_BASE}/oauth/v1/access-tokens/${encodeURIComponent(accessToken)}`,
      { method: 'GET' },
      'INVALID_RESPONSE',
    );
    if (!res.ok) {
      throw new HubSpotOAuthError('INVALID_RESPONSE', `HubSpot respondeu HTTP ${res.status} ao consultar o token.`, res.status);
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new HubSpotOAuthError('INVALID_RESPONSE', 'Resposta de token-info inválida.');
    return {
      hubId: typeof body.hub_id === 'number' ? body.hub_id : undefined,
      hubDomain: typeof body.hub_domain === 'string' ? body.hub_domain : undefined,
      scopes: Array.isArray(body.scopes) ? body.scopes.filter((s): s is string => typeof s === 'string') : [],
      expiresInSeconds: typeof body.expires_in === 'number' ? body.expires_in : undefined,
    };
  }

  private async exchangeToken(
    fields: Record<string, string>,
    failureCode: HubSpotOAuthErrorCode,
  ): Promise<HubSpotOAuthTokens> {
    const clientSecret = await this.config.clientSecretProvider();
    if (!clientSecret) {
      throw new HubSpotOAuthError('INVALID_CONFIG', 'client_secret indisponível no cofre.');
    }
    const body = new URLSearchParams({
      ...fields,
      client_id: this.config.clientId,
      client_secret: clientSecret,
    });
    const res = await this.fetchWithTimeout(
      HUBSPOT_TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      failureCode,
    );
    if (!res.ok) {
      // Não ler/ecoar o corpo: ele pode conter detalhe sensível do provedor.
      throw new HubSpotOAuthError(failureCode, `HubSpot respondeu HTTP ${res.status} na troca de token.`, res.status);
    }
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const accessToken = payload?.access_token;
    const refreshToken = payload?.refresh_token;
    const expiresIn = payload?.expires_in;
    if (typeof accessToken !== 'string' || !accessToken || typeof expiresIn !== 'number' || expiresIn <= 0) {
      throw new HubSpotOAuthError('INVALID_RESPONSE', 'Resposta de token do HubSpot sem access_token/expires_in válidos.');
    }
    return {
      auth: {
        type: 'oauth2',
        accessToken,
        refreshToken: typeof refreshToken === 'string' && refreshToken ? refreshToken : undefined,
        expiresAt: new Date(this.config.nowMs() + expiresIn * 1000).toISOString(),
      },
      tokenType: typeof payload?.token_type === 'string' ? payload.token_type : 'bearer',
      expiresInSeconds: expiresIn,
      scopes: Array.isArray(payload?.scopes)
        ? payload.scopes.filter((s): s is string => typeof s === 'string')
        : undefined,
      hubId: typeof payload?.hub_id === 'number' ? payload.hub_id : undefined,
    };
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    failureCode: HubSpotOAuthErrorCode,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      return await this.config.fetchFn(url, { ...init, signal: controller.signal });
    } catch {
      // Sem detalhe do erro de rede: pode conter URL com token no path.
      throw new HubSpotOAuthError('NETWORK', `Falha de rede ao falar com o HubSpot (${failureCode}).`);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** True se o access token expira dentro da margem (default 60s) — hora do refresh. */
export function isHubSpotAccessTokenExpiring(
  expiresAtIso: string | undefined,
  nowMs: number = Date.now(),
  skewMs = 60_000,
): boolean {
  if (!expiresAtIso) return true;
  const expiresAt = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresAt)) return true;
  return expiresAt - skewMs <= nowMs;
}

/**
 * Redação para log/erro (frente 05 C5): remove valores de chaves sensíveis e
 * padrões Bearer/código em texto livre. Defesa em profundidade — o caminho
 * principal continua sendo nunca logar segredo.
 */
export function redactHubSpotOAuthSecrets(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redigido]')
      .replace(/([?&](?:code|state|access_token|refresh_token)=)[^&\s]+/gi, '$1[redigido]')
      .replace(/(\/(?:access-tokens|refresh-tokens)\/)[^/\s?]+/g, '$1[redigido]');
  }
  if (Array.isArray(value)) return value.map(redactHubSpotOAuthSecrets);
  if (value && typeof value === 'object') {
    const sensitive = /^(access_?token|refresh_?token|client_?secret|code|state|authorization|api_?key)$/i;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        sensitive.test(k) ? '[redigido]' : redactHubSpotOAuthSecrets(v),
      ]),
    );
  }
  return value;
}

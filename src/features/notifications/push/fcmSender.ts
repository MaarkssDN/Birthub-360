import { createSign } from 'node:crypto';

/**
 * Sender real de push Android via FCM HTTP v1 (OP-005, Agente 68 — Paco).
 *
 * Substitui o caminho simulado: com service account configurada, o envio é
 * uma chamada real ao Google (OAuth2 JWT-bearer + `messages:send`) e
 * `delivered: true` só sai com o `name` da mensagem devolvido pelo FCM.
 * Sem configuração, o resultado é `provider_not_configured` — nunca uma
 * entrega fingida. Token do aparelho e chave privada nunca são logados nem
 * devolvidos no resultado.
 *
 * Configuração (ambiente do servidor, fora do repositório):
 * - `FCM_PROJECT_ID` — projeto Firebase do app Android.
 * - `FCM_CLIENT_EMAIL` — e-mail da service account.
 * - `FCM_PRIVATE_KEY` — chave privada PEM da service account (`\n` escapado
 *   é aceito, padrão de variável de ambiente).
 *
 * Fora deste módulo (donos próprios, MOD-04 residual da OP-005): plugin
 * Capacitor/`google-services.json`/permissão Android (Squad 80), registro de
 * aparelhos e plano de despacho (Pia 84), idempotência cross-instância
 * (schema, Pietro 11) e validação em aparelho real.
 */

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface FcmPushInput {
  /** Token de registro FCM do aparelho (resolvido no servidor, nunca logado). */
  deviceToken: string;
  title: string;
  body: string;
  /** Dados do deep link; FCM exige valores string. */
  data?: Record<string, string>;
  collapseKey?: string;
  ttlSeconds?: number;
  priority?: 'normal' | 'high';
}

export type FcmSendResult =
  | { delivered: true; messageId: string }
  | {
      delivered: false;
      state: 'provider_not_configured' | 'invalid_token' | 'retryable_error' | 'fatal_error';
      providerCode: string;
      httpStatus?: number;
    };

type FetchFn = typeof fetch;

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_TTL_SECONDS = 28 * 24 * 60 * 60;

export function loadFcmConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): FcmConfig | null {
  const projectId = env.FCM_PROJECT_ID?.trim();
  const clientEmail = env.FCM_CLIENT_EMAIL?.trim();
  const privateKey = env.FCM_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (!projectId || !clientEmail || !privateKey) return null;
  return { projectId, clientEmail, privateKey };
}

function base64Url(input: string): string {
  return Buffer.from(input).toString('base64url');
}

function buildServiceAccountJwt(config: FcmConfig, nowSeconds: number): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(
    JSON.stringify({
      iss: config.clientEmail,
      scope: FCM_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(config.privateKey).toString('base64url');
  return `${header}.${claims}.${signature}`;
}

interface FcmErrorBody {
  error?: {
    status?: string;
    details?: Array<{ errorCode?: string }>;
  };
}

function providerCodeFrom(body: unknown, httpStatus: number): string {
  const error = (body as FcmErrorBody | null)?.error;
  const detailCode = error?.details?.find((detail) => detail.errorCode)?.errorCode;
  return detailCode ?? error?.status ?? `HTTP_${httpStatus}`;
}

const INVALID_TOKEN_CODES: ReadonlySet<string> = new Set([
  'UNREGISTERED',
  'INVALID_ARGUMENT',
  'registration-token-not-registered',
]);

const RETRYABLE_CODES: ReadonlySet<string> = new Set([
  'UNAVAILABLE',
  'INTERNAL',
  'RESOURCE_EXHAUSTED',
  'QUOTA_EXCEEDED',
]);

export class FcmSender {
  private cachedAccessToken: { value: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly config: FcmConfig | null,
    private readonly fetchFn: FetchFn = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  static fromEnv(fetchFn: FetchFn = fetch): FcmSender {
    return new FcmSender(loadFcmConfigFromEnv(), fetchFn);
  }

  get configured(): boolean {
    return this.config !== null;
  }

  private async accessToken(): Promise<string> {
    if (!this.config) throw new Error('FCM não configurado');
    const nowMs = this.now().getTime();
    if (this.cachedAccessToken && this.cachedAccessToken.expiresAtMs > nowMs + 60_000) {
      return this.cachedAccessToken.value;
    }
    const assertion = buildServiceAccountJwt(this.config, Math.floor(nowMs / 1000));
    const response = await this.fetchFn(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`OAuth FCM recusado (HTTP ${response.status})`);
    }
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('OAuth FCM sem access_token');
    this.cachedAccessToken = {
      value: body.access_token,
      expiresAtMs: nowMs + (body.expires_in ?? 3600) * 1000,
    };
    return body.access_token;
  }

  async send(input: FcmPushInput): Promise<FcmSendResult> {
    if (!this.config) {
      return { delivered: false, state: 'provider_not_configured', providerCode: 'NO_CONFIG' };
    }
    if (!input.deviceToken?.trim() || !input.title?.trim() || !input.body?.trim()) {
      return { delivered: false, state: 'fatal_error', providerCode: 'INVALID_INPUT' };
    }
    const ttlSeconds = Math.min(
      Math.max(Math.trunc(input.ttlSeconds ?? 24 * 60 * 60), 0),
      MAX_TTL_SECONDS,
    );
    try {
      const token = await this.accessToken();
      const response = await this.fetchFn(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/messages:send`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: input.deviceToken,
              notification: { title: input.title.slice(0, 120), body: input.body.slice(0, 240) },
              ...(input.data ? { data: input.data } : {}),
              android: {
                priority: input.priority === 'high' ? 'HIGH' : 'NORMAL',
                ttl: `${ttlSeconds}s`,
                ...(input.collapseKey ? { collapse_key: input.collapseKey.slice(0, 64) } : {}),
              },
            },
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const messageId = (body as { name?: string } | null)?.name;
        if (messageId) return { delivered: true, messageId };
        return {
          delivered: false,
          state: 'fatal_error',
          providerCode: 'NO_MESSAGE_ID',
          httpStatus: response.status,
        };
      }
      const providerCode = providerCodeFrom(body, response.status);
      if (INVALID_TOKEN_CODES.has(providerCode)) {
        return {
          delivered: false,
          state: 'invalid_token',
          providerCode,
          httpStatus: response.status,
        };
      }
      if (RETRYABLE_CODES.has(providerCode) || response.status >= 500) {
        return {
          delivered: false,
          state: 'retryable_error',
          providerCode,
          httpStatus: response.status,
        };
      }
      return { delivered: false, state: 'fatal_error', providerCode, httpStatus: response.status };
    } catch {
      // Rede/timeout/OAuth: transitório por padrão, sem vazar token nem chave.
      return { delivered: false, state: 'retryable_error', providerCode: 'NETWORK_ERROR' };
    }
  }
}

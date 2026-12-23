import * as SentryReact from '@sentry/react';
import { sanitizePiiFromCrashString } from '../../mobile/telemetry/sentry.js';

// PEND-186 (Agente 88): scrubbing de PII/credenciais antes de qualquer evento sair do
// cliente. Sem isso, o Sentry recebia IP do usuário, cookies de sessão e URLs de request
// com query params sensíveis (?token=, deep links OAuth) em breadcrumbs/transactions.
const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-csrf-token',
  'x-auth-token',
]);

const SENSITIVE_URL_PARAM =
  /([?&#](?:token|access_token|refresh_token|id_token|auth_token|auth|code|secret|api_?key|password|jwt|session|bearer|credential|credentials|signature|sig)=)[^&#]*/gi;

const JWT_OR_BEARER = /Bearer\s+\S+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

function scrubString(value: string): string {
  // Sanitizador mobile (telefone/CNPJ/nome de lead/e-mail/CPF/tokens) ligado
  // ao beforeSend real — antes só era exercitado em teste unitário.
  return sanitizePiiFromCrashString(value)
    .replace(SENSITIVE_URL_PARAM, '$1[REDACTED]')
    .replace(JWT_OR_BEARER, '[REDACTED]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[REDACTED_CPF]');
}

function scrubUrlLike(value: unknown): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map(scrubUrlLike);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubUrlLike(v);
    return out;
  }
  return value;
}

/**
 * Remove credenciais/PII do evento antes do envio. Exportado para teste unitário —
 * muta e devolve o mesmo objeto (contrato do beforeSend do Sentry).
 */
export function scrubSentryEvent<T>(event: T): T {
  const e = event as {
    request?: {
      url?: unknown;
      query_string?: unknown;
      headers?: Record<string, unknown>;
      cookies?: unknown;
      data?: unknown;
    };
    user?: { id?: unknown; ip_address?: unknown; email?: unknown; name?: unknown; username?: unknown };
    breadcrumbs?: Array<{ message?: unknown; data?: Record<string, unknown> }>;
    message?: unknown;
    exception?: { values?: Array<{ value?: unknown }> };
    extra?: Record<string, unknown>;
  };

  if (typeof e.message === 'string') e.message = scrubString(e.message);
  if (Array.isArray(e.exception?.values)) {
    for (const v of e.exception.values) {
      if (v && typeof v.value === 'string') v.value = scrubString(v.value);
    }
  }
  if (e.extra && typeof e.extra === 'object') {
    e.extra = scrubUrlLike(e.extra) as Record<string, unknown>;
  }

  if (e.request) {
    if (e.request.headers && typeof e.request.headers === 'object') {
      for (const name of Object.keys(e.request.headers)) {
        if (SENSITIVE_HEADER_NAMES.has(name.toLowerCase())) {
          // undefined (e não delete) por lint/performance/noDelete; o serializer JSON do
          // Sentry descarta chaves undefined, então o header não é enviado.
          e.request.headers[name] = undefined;
        }
      }
    }
    e.request.cookies = undefined;
    e.request.url = scrubUrlLike(e.request.url);
    e.request.query_string = scrubUrlLike(e.request.query_string);
    e.request.data = scrubUrlLike(e.request.data);
  }

  if (e.user) {
    e.user.ip_address = undefined;
    e.user.email = undefined;
    e.user.name = undefined;
    e.user.username = undefined;
    if (typeof e.user.id === 'string') e.user.id = scrubString(e.user.id);
  }

  if (Array.isArray(e.breadcrumbs)) {
    for (const crumb of e.breadcrumbs) {
      if (crumb && typeof crumb.message === 'string') crumb.message = scrubString(crumb.message);
      if (crumb?.data) crumb.data = scrubUrlLike(crumb.data) as Record<string, unknown>;
    }
  }

  return event;
}

// Inicializa o Sentry apenas no contexto do browser (React).
// No servidor (server.ts), o @sentry/node é importado diretamente lá.
// Usa import.meta.env (Vite) em vez de process.env (Node), que não existe no browser.
export function initSentry(isServer: boolean) {
  if (isServer) return; // no-op no servidor — server.ts usa @sentry/node diretamente

  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;

  SentryReact.init({
    dsn,
    environment: import.meta.env.MODE ?? 'development',
    tracesSampleRate: import.meta.env.PROD ? 0.2 : 1.0,
    // PEND-186: não anexar IP, cookies e headers de sessão automaticamente.
    sendDefaultPii: false,
    beforeSend: (event) => scrubSentryEvent(event),
  });
}

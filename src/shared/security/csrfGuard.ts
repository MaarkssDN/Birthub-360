import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { parseAllowedOrigins } from '../../config/network.js';

/**
 * Proteção CSRF por validação estrita de Origin/Referer (SEC-002).
 */

const WEBHOOK_PATHS: readonly RegExp[] = [
  /^\/api\/integrations\/birth-voice\/webhook\/?$/,
  /^\/api\/integrations\/3cx\/webhook(\/|$)/,
  /^\/api\/webhooks\/(voice-result|email|signature)(\/|$)/,
  /^\/api\/integrations\/bitrix\/webhook\/[^/]+\/?$/,
  /^\/api\/integrations\/chatwoot\/webhook\/?$/,
  /^\/api\/integrations\/stripe\/webhook\/[^/]+\/?$/,
];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isLocalDevOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(
    origin,
  );
}

// FIX-AUTH-16: conjunto calculado UMA vez na carga do módulo com o parse
// fail-closed compartilhado (src/config/network.ts) — antes era refeito a
// cada requisição com split sem validação, e entrada inválida virava origem
// aceita. Configuração inválida agora falha o boot, não a requisição.
// PUBLIC_BASE_URL é a URL da própria aplicação: entra só pela origem, como
// antes (scheme http de deploy próprio não é rejeitado aqui).
const ALLOWED_ORIGINS: ReadonlySet<string> = (() => {
  const allowed = new Set<string>(
    parseAllowedOrigins(env.ALLOWED_ORIGINS, {
      production: env.NODE_ENV === 'production',
    }),
  );
  if (env.PUBLIC_BASE_URL) {
    try {
      allowed.add(new URL(env.PUBLIC_BASE_URL).origin);
    } catch {}
  }
  return allowed;
})();

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return env.NODE_ENV !== 'production' && isLocalDevOrigin(origin);
}

function deny(res: Response, error: string): void {
  res.status(403).json({ success: false, code: 'FORBIDDEN', error, retryable: false });
}

export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  // FIX-AUTH-100: contexto malformado (mount sem o Express canônico)
  // lançava TypeError em vez de negar 403 fail-closed — originalUrl ou
  // headers ausentes/não-objeto, authorization em array (header
  // repetido) e Origin/Referer fora da forma string (array com origem
  // válida era coagido por new URL e passava). Só string conta como
  // caminho/cabeçalho; cookie presente em qualquer forma conta como
  // cookie (Bearer não dispensa). Válido segue exatamente como antes.
  const path =
    typeof req.originalUrl === 'string' ? (req.originalUrl.split('?')[0] ?? '') : '';
  if (WEBHOOK_PATHS.some((pattern) => pattern.test(path))) {
    next();
    return;
  }

  const headers: Record<string, unknown> =
    req.headers && typeof req.headers === 'object' && !Array.isArray(req.headers)
      ? (req.headers as Record<string, unknown>)
      : {};
  const authorization = headers.authorization;
  const hasBearer =
    typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ');
  const hasCookie = headers.cookie !== undefined && headers.cookie !== '';
  if (hasBearer && !hasCookie) {
    next();
    return;
  }

  const origin = typeof headers.origin === 'string' ? headers.origin : undefined;
  const referer = typeof headers.referer === 'string' ? headers.referer : undefined;
  if (
    (headers.origin !== undefined && origin === undefined) ||
    (headers.referer !== undefined && referer === undefined)
  ) {
    deny(res, 'CSRF: Origin/Referer malformado.');
    return;
  }

  if (!origin && !referer) {
    deny(res, 'CSRF: cabeçalho Origin/Referer ausente.');
    return;
  }

  if (origin && !isAllowedOrigin(origin)) {
    deny(res, 'CSRF: Origin não permitida.');
    return;
  }

  if (referer) {
    const refererOrigin = originOf(referer);
    if (!refererOrigin || !isAllowedOrigin(refererOrigin)) {
      deny(res, 'CSRF: Referer não permitido.');
      return;
    }
  }

  next();
}

import type { Application, NextFunction, Request, Response } from 'express';
import { logger } from '../../lib/logger.js';

/** Métodos que o roteador da API declara/atende. Qualquer outro (QUERY, PROPFIND...) é "não padrão". */
export const STANDARD_METHODS = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
] as const;

interface RouterLayer {
  match(path: string): boolean;
  path?: string;
  route?: { methods: Record<string, boolean>; path?: unknown };
  handle?: { stack?: RouterLayer[] };
}

/** Limite do caminho inspecionado: acima disso nenhuma rota real casa; evita trabalho com input hostil. */
const MAX_INSPECTED_PATH_LENGTH = 2048;

/**
 * Chama o matcher JÁ COMPILADO da camada do roteador (compilado na montagem da rota, nunca a partir
 * da requisição). O caminho da requisição é só o argumento — nenhuma RegExp é construída com ele.
 * `Reflect.apply` deixa explícito que não é `String.prototype.match(<regex vinda do input>)`.
 */
function layerMatches(layer: RouterLayer, path: string): boolean {
  // Nem toda entrada da pilha é uma Layer do router (sub-apps, handlers com `.stack` string...).
  if (typeof layer?.match !== 'function') return false;
  return Reflect.apply(layer.match, layer, [path]) === true;
}

/**
 * Rotas catch-all (fallback da SPA em mountFrontend: `/{*splat}`, `*`, `/*`) casam com qualquer
 * caminho `/api/...` e NÃO declaram métodos da API — contá-las faria todo GET parecer "permitido".
 * Comparação de string; nenhuma regex construída a partir de input.
 */
function isCatchAllRoute(routePath: unknown): boolean {
  return (
    typeof routePath === 'string' &&
    (routePath === '*' ||
      routePath.startsWith('/*') ||
      routePath.startsWith('/{*') ||
      routePath.startsWith('{*'))
  );
}

/** Recolhe os métodos declarados para `path` percorrendo a pilha do roteador (inclui sub-routers). */
function collectFromStack(stack: RouterLayer[], path: string, out: Set<string>): void {
  for (const layer of stack) {
    if (!layerMatches(layer, path)) continue;
    if (layer.route && isCatchAllRoute(layer.route.path)) continue;
    if (layer.route && typeof layer.route.methods === 'object') {
      const { methods } = layer.route;
      if (methods._all) {
        for (const m of STANDARD_METHODS) out.add(m);
      }
      for (const [name, enabled] of Object.entries(methods)) {
        if (enabled && name !== '_all') out.add(name.toUpperCase());
      }
    } else if (Array.isArray(layer.handle?.stack)) {
      const prefix = layer.path ?? '';
      collectFromStack(layer.handle!.stack as RouterLayer[], path.slice(prefix.length) || '/', out);
    }
  }
}

/** Métodos declarados em rotas Express montadas em `app` que casam com `path` (sem query string). */
export function expressAllowedMethods(app: Application, path: string): Set<string> {
  const out = new Set<string>();
  if (path.length > MAX_INSPECTED_PATH_LENGTH) return out;
  try {
    const stack = (app as unknown as { router?: { stack?: RouterLayer[] } }).router?.stack;
    if (Array.isArray(stack)) collectFromStack(stack, path, out);
  } catch (err: unknown) {
    // Falha aberta: a introspecção NUNCA pode transformar uma requisição válida em 500. Sem
    // métodos conhecidos, o chamador segue o fluxo normal (handler real / 404).
    logger.warn(
      { err: err instanceof Error ? { name: err.name, message: err.message } : 'unknown' },
      'METHOD_NOT_ALLOWED_INTROSPECTION_FAILED',
    );
    return new Set<string>();
  }
  return out;
}

/** Normaliza o conjunto: HEAD acompanha GET e OPTIONS é sempre respondido. */
export function toAllowHeader(methods: Iterable<string>): string {
  const set = new Set(methods);
  if (set.has('GET')) set.add('HEAD');
  if (set.size > 0) set.add('OPTIONS');
  return STANDARD_METHODS.filter((m) => set.has(m)).join(', ');
}

/**
 * Envelope RFC 7807 idêntico ao de `errorHandler.sendError` (mesmo `type`, `code`, `instance`
 * sem query e `requestId` do observability/header — nunca um segundo mecanismo de id), mantendo
 * `success`/`error` por compatibilidade. Respondido aqui, e não via `next(AppError)`, porque o
 * `errorHandler` loga todo erro em nível `error`: 404/405 de rota são erro do pedido, não do
 * servidor, e devem logar em `info` (requisito do dono de `src/bootstrap/**`).
 */
export function sendProblem(
  req: Request,
  res: Response,
  status: 400 | 401 | 403 | 404 | 405 | 409 | 422 | 429 | 500 | 502 | 503,
  error: string,
): void {
  const codes = {
    400: 'VALIDATION_ERROR',
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    405: 'METHOD_NOT_ALLOWED',
    409: 'CONFLICT',
    422: 'UNPROCESSABLE_ENTITY',
    429: 'RATE_LIMITED',
    500: 'INTERNAL_ERROR',
    502: 'BAD_GATEWAY',
    503: 'SERVICE_UNAVAILABLE',
  } as const;
  const code = codes[status];
  const observability = (req as { observability?: { requestId?: unknown } }).observability;
  const headerId = res.getHeader('x-request-id');
  const requestId =
    typeof observability?.requestId === 'string' && observability.requestId
      ? observability.requestId
      : typeof headerId === 'string' && headerId
        ? headerId
        : undefined;
  const instance = fullPath(req) || '/';
  if (status < 500) {
    logger.info({ status, method: req.method, instance, requestId }, 'API_ROUTE_NOT_MATCHED');
  }
  const accept = req.header?.('accept') ?? req.headers?.accept;
  if (accept?.includes('application/problem+json')) {
    res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  }
  res.status(status).json({
    success: false,
    error,
    code,
    retryable: status >= 500 || status === 429,
    requestId,
    type: `https://api.birthhub360.com/errors/${code.toLowerCase().replace(/_/g, '-')}`,
    title: error,
    status,
    detail: error,
    instance,
  });
}

/**
 * Se o caminho existe para outros métodos mas não para `req.method`, responde 405 + `Allow`
 * (RFC 9110 §15.5.6) e devolve true. Caminho inexistente ou método permitido → false (o chamador
 * segue o fluxo normal, inclusive o 404). OPTIONS nunca é bloqueado (preflight CORS).
 */
export function respondIfMethodNotAllowed(
  req: Request,
  res: Response,
  allowed: Set<string>,
): boolean {
  if (allowed.size === 0 || req.method === 'OPTIONS') return false;
  const effective = new Set(allowed);
  if (effective.has('GET')) effective.add('HEAD');
  if (effective.has(req.method)) return false;
  res.setHeader('Allow', toAllowHeader(effective));
  sendProblem(req, res, 405, 'Método não permitido.');
  return true;
}

/** Caminho da requisição sem query string, relativo à raiz do app. */
export function fullPath(req: Request): string {
  const url = req.originalUrl ?? req.url;
  const q = url.indexOf('?');
  return q === -1 ? url : url.slice(0, q);
}

/** Fallback de `/api`: 405 quando o caminho existe para outro método; senão 404. */
export function apiNotFoundOrMethodNotAllowed(app: Application) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // OPTIONS/preflight nunca é capturado aqui: o CORS responde antes na cadeia real;
    // se chegar até o fallback, segue o fluxo normal em vez de virar 404 do guard.
    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    if (respondIfMethodNotAllowed(req, res, expressAllowedMethods(app, fullPath(req)))) return;
    sendProblem(req, res, 404, 'Not found');
  };
}

/**
 * Guard ANTES dos gates de autenticação: métodos que nenhum handler da API atende (TRACE, CONNECT
 * e não padrão como QUERY/PROPFIND) em caminho existente → 405 + Allow, em vez de cair no gate de
 * auth (401) ou no 404. Métodos padrão (GET/POST/...) não são tocados aqui — a checagem deles
 * continua no fallback final de `/api`, que só roda depois de todos os handlers.
 */
export function unsupportedMethodGuard(app: Application) {
  const handled = new Set<string>(STANDARD_METHODS);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (handled.has(req.method)) {
      next();
      return;
    }
    if (respondIfMethodNotAllowed(req, res, expressAllowedMethods(app, fullPath(req)))) return;
    next();
  };
}

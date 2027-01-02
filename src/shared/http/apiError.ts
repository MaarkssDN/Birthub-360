/**
 * C45 — Formato único de erro da API (núcleo puro, sem Prisma/env/logger).
 *
 * Contrato de toda resposta de erro HTTP:
 *   { success:false, error, code, retryable, requestId?, details?,
 *     type, title, status, detail, instance }   (RFC 7807 + envelope legado)
 *
 * - `code` é estável e legível por máquina; `error`/`detail` é a mensagem
 *   em pt-BR para a pessoa. Consumidor decide pelo `code`, nunca parseando texto.
 * - Erros tipados recentes preservam o próprio código (ex.: 503
 *   CAPABILITY_UNAVAILABLE, BILLING_UNAVAILABLE) em vez de colapsar no
 *   genérico do status — ver `AppError(message, status, details, code)`.
 * - Nada de ecoar PII/segredo/payload: `details` passa por redação de chaves
 *   sensíveis e teto de tamanho/profundidade antes de sair; a mensagem de
 *   5xx em ambiente restrito é genérica (regra no errorHandler).
 * - Este módulo é leve de propósito: rotas/middlewares que respondem erro
 *   direto (sem `next(err)`) importam `sendApiError` daqui sem arrastar
 *   Prisma/env para o grafo de imports.
 */

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CONFLICT'
  | 'GONE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'UNPROCESSABLE_ENTITY'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'BAD_GATEWAY'
  | 'SERVICE_UNAVAILABLE'
  | 'CAPABILITY_UNAVAILABLE'
  | 'BILLING_UNAVAILABLE'
  | 'TIMEOUT'
  | 'BAD_REQUEST';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  details?: unknown;
  /** Código estável de erro, para o consumidor decidir programaticamente sem parsear `error`. */
  code?: ApiErrorCode;
  /** Mesmo id de `x-request-id` (ver `observability.ts`) — nunca um segundo mecanismo de id. */
  requestId?: string;
  /** Regra: 5xx e timeouts (408/504) são retentáveis; 4xx de validação/autorização/conflito não são. */
  retryable?: boolean;

  // ── RFC 7807 (Problem Details for HTTP APIs) ───────────────────────────
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  stack?: never; // Estritamente proibido no envelope de resposta do cliente
}

/**
 * Erro de aplicação com status HTTP e, opcionalmente, código tipado.
 * Assinatura legada preservada: `new AppError(mensagem, status, details?)`
 * continua válida em todo o código existente; o 4º argumento é novo.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly code?: ApiErrorCode;

  constructor(message: string, statusCode: number = 400, details?: unknown, code?: ApiErrorCode) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype); // restore prototype chain
  }
}

/** Status fora de 400–599 viraria RangeError dentro do próprio handler — normalizar sempre. */
export function sanitizeStatusCode(statusCode: unknown): number {
  return typeof statusCode === 'number' &&
    Number.isInteger(statusCode) &&
    statusCode >= 400 &&
    statusCode < 600
    ? statusCode
    : 500;
}

/** Mapeia status HTTP -> `code` genérico estável (quando não há código tipado). */
export function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 405:
      return 'METHOD_NOT_ALLOWED';
    case 409:
      return 'CONFLICT';
    case 410:
      return 'GONE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 429:
      return 'RATE_LIMITED';
    case 502:
      return 'BAD_GATEWAY';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    case 408:
    case 504:
      return 'TIMEOUT';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}

/** Mensagem padrão em pt-BR por status — usada quando quem lança não traz mensagem segura. */
export function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Dados inválidos na requisição.';
    case 401:
      return 'Autenticação necessária.';
    case 403:
      return 'Acesso não permitido.';
    case 404:
      return 'Registro não encontrado.';
    case 405:
      return 'Método não permitido.';
    case 409:
      return 'Conflito de dados.';
    case 410:
      return 'Este recurso não está mais disponível.';
    case 415:
      return 'Formato de conteúdo não suportado.';
    case 422:
      return 'Não foi possível processar os dados enviados.';
    case 429:
      return 'Muitas requisições. Tente novamente em instantes.';
    case 502:
      return 'Serviço externo indisponível no momento.';
    case 503:
      return 'Serviço temporariamente indisponível.';
    case 408:
    case 504:
      return 'Tempo limite esgotado. Tente novamente.';
    default:
      return status >= 500 ? 'Erro Interno do Servidor' : 'Requisição inválida.';
  }
}

/** 5xx/408/429 são retentáveis (com backoff no 429); outro 4xx, não. */
export function isRetryableStatus(status: number): boolean {
  if (status === 408 || status === 429) return true;
  return status >= 500;
}

const SENSITIVE_KEY =
  /(pass(word|wd)?|secret|token|authorization|cookie|api[-_]?key|credential|private[-_]?key|cpf|cnpj|card|cartao|senha)/i;
const MAX_DETAILS_DEPTH = 4;
const MAX_DETAILS_ITEMS = 50;
const MAX_DETAILS_STRING = 500;

/**
 * Redige `details` antes de ele sair na resposta: chaves sensíveis viram
 * '[redigido]', strings longas são cortadas e a estrutura tem teto de
 * profundidade/itens — `details` nunca é eco do payload recebido.
 */
export function redactErrorDetails(value: unknown, depth: number = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_DETAILS_STRING
      ? `${value.slice(0, MAX_DETAILS_STRING)}…`
      : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_DETAILS_DEPTH) return '[truncado]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_DETAILS_ITEMS).map((item) => redactErrorDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(
      0,
      MAX_DETAILS_ITEMS,
    )) {
      out[key] = SENSITIVE_KEY.test(key) ? '[redigido]' : redactErrorDetails(entry, depth + 1);
    }
    return out;
  }
  return '[omitido]';
}

export interface ApiErrorBodyOptions {
  code?: ApiErrorCode;
  details?: unknown;
  requestId?: string;
  instance?: string;
  retryable?: boolean;
}

/** Monta o corpo único de erro (envelope legado + RFC 7807), já redigido. */
export function buildApiErrorBody(
  status: number,
  message: string,
  options?: ApiErrorBodyOptions,
): ApiResponse {
  const safeStatus = sanitizeStatusCode(status);
  const code = options?.code ?? codeForStatus(safeStatus);
  const error = message?.trim() ? message : defaultMessageForStatus(safeStatus);
  const instance = (options?.instance ?? '/').split('?')[0] || '/';
  const body: ApiResponse = {
    success: false,
    error,
    code,
    retryable: options?.retryable ?? isRetryableStatus(safeStatus),
    requestId: options?.requestId,
    type: `https://api.birthhub360.com/errors/${code.toLowerCase().replace(/_/g, '-')}`,
    title: error,
    status: safeStatus,
    detail: error,
    instance,
  };
  if (options?.details !== undefined) body.details = redactErrorDetails(options.details);
  return body;
}

/** Estrutural mínimo de req/res — evita acoplar o núcleo ao Express inteiro. */
export interface ApiErrorRequestLike {
  originalUrl?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  header?: (name: string) => string | undefined;
  observability?: { requestId?: unknown };
}
export interface ApiErrorResponseLike {
  status(code: number): ApiErrorResponseLike;
  json(body: unknown): unknown;
  getHeader?: (name: string) => unknown;
  setHeader?: (name: string, value: string) => unknown;
}

/** Reaproveita o `x-request-id` já gerado pela observabilidade — nunca gera um segundo id. */
export function resolveRequestId(
  req: ApiErrorRequestLike,
  res: ApiErrorResponseLike,
): string | undefined {
  const fromObservability = req.observability?.requestId;
  if (typeof fromObservability === 'string' && fromObservability) return fromObservability;
  if (Array.isArray(fromObservability) && fromObservability[0]) return String(fromObservability[0]);
  const headerValue = res.getHeader?.('x-request-id');
  if (typeof headerValue === 'string' && headerValue) return headerValue;
  const rawReqHeader = req.headers?.['x-request-id'];
  if (typeof rawReqHeader === 'string' && rawReqHeader) return rawReqHeader;
  if (Array.isArray(rawReqHeader) && rawReqHeader[0]) return rawReqHeader[0];
  return undefined;
}

/**
 * Resposta de erro direta no formato único — para rotas/middlewares que hoje
 * fazem `res.status(x).json({ success:false, error })` sem `code`.
 * Migração segura: só ACRESCENTA campos; `success`/`error`/status não mudam.
 */
export function sendApiError(
  req: ApiErrorRequestLike,
  res: ApiErrorResponseLike,
  status: number,
  message: string,
  options?: { code?: ApiErrorCode; details?: unknown },
): void {
  const safeStatus = sanitizeStatusCode(status);
  const body = buildApiErrorBody(safeStatus, message, {
    code: options?.code,
    details: options?.details,
    requestId: resolveRequestId(req, res),
    instance: req.originalUrl || req.url || '/',
  });
  const accept = req.header?.('accept') ?? req.headers?.accept;
  if (typeof accept === 'string' && accept.includes('application/problem+json')) {
    res.setHeader?.('Content-Type', 'application/problem+json; charset=utf-8');
  }
  res.status(safeStatus).json(body);
}

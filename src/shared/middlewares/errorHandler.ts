import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import type { IObservabilityRequest } from './observability.js';

/**
 * Taxonomia estável de `code` de erro, exposta no corpo da resposta (ver checklist de contratos
 * do produto — Agente 18). Deriva do status HTTP e, quando o tipo de erro já lançado no código
 * permite mais precisão (ZodError, `AppError`, `Prisma.PrismaClientKnownRequestError`), do próprio
 * tipo. Propositalmente pequena: cobre os status HTTP que este backend já lança hoje via
 * `AppError`/rotas (400, 401, 403, 404, 405, 409, 410, 415, 422, 429, 500, 502, 503, 504) — não é
 * uma taxonomia inventada do zero, e novos códigos só devem ser adicionados quando um novo status
 * HTTP passar a ser lançado de verdade.
 */
export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CONFLICT'
  | 'GONE'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'UNPROCESSABLE_ENTITY'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'BAD_GATEWAY'
  | 'SERVICE_UNAVAILABLE'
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

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number = 400, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype); // restore prototype chain
  }
}

/**
 * `err.statusCode` vem de fontes heterogêneas: `AppError` (a convenção é inteiro 4xx/5xx, mas
 * nada impede um dev de passar valor inválido), middlewares de terceiros (`http-errors`,
 * `multer`, `body-parser`) e erros arbitrários. Um status fora de 400–599 faria `res.status()`
 * lançar `RangeError` DENTRO do próprio error handler — o que faz o Express cair no handler de
 * erro default e devolver uma página HTML de erro (em dev, com stack). Normalizar aqui mantém o
 * contrato JSON garantido para qualquer entrada.
 */
function sanitizeStatusCode(statusCode: unknown): number {
  return typeof statusCode === 'number' &&
    Number.isInteger(statusCode) &&
    statusCode >= 400 &&
    statusCode < 600
    ? statusCode
    : 500;
}

const PG_INPUT_DATA_SQLSTATES = ['22021', '22P05', '22P02', '22008'] as const;

/** Erro do Prisma cujo SQLSTATE de origem é uma rejeição de dado de entrada (ver uso no handler). */
function isPostgresInputDataError(err: unknown): boolean {
  if (
    !(
      err instanceof Prisma.PrismaClientKnownRequestError ||
      err instanceof Prisma.PrismaClientUnknownRequestError
    )
  ) {
    return false;
  }
  const meta = (err as { meta?: { code?: unknown } }).meta;
  const sqlstate = typeof meta?.code === 'string' ? meta.code : undefined;
  if (sqlstate && (PG_INPUT_DATA_SQLSTATES as readonly string[]).includes(sqlstate)) return true;
  const message = err.message ?? '';
  return PG_INPUT_DATA_SQLSTATES.some((code) => message.includes(code));
}

function isRestrictedEnvironment(): boolean {
  const nodeEnv = (process.env.NODE_ENV || env.NODE_ENV || '').toLowerCase();
  const appEnv = (process.env.APP_ENV || '').toLowerCase();
  return (
    env.NODE_ENV === 'production' ||
    nodeEnv === 'production' ||
    nodeEnv === 'staging' ||
    appEnv === 'production' ||
    appEnv === 'staging'
  );
}

/**
 * Regra de exposição de `error.message` ao cliente (checklist de contratos — nunca vazar
 * stack/PII): em produção e staging, TODO erro 5xx recebe mensagem genérica, independente do tipo —
 * `AppError` com 502/503/504 também pode carregar detalhe de upstream no `message`
 * (ex.: `faultstring` do Omie, erro bruto do Slack/Stripe em integrações externas).
 * Em desenvolvimento/teste a mensagem real é preservada para
 * depuração. Erros 4xx mantêm a mensagem: são erros do pedido, escritos para o usuário final.
 */
function clientSafeMessage(err: Error, status: number): string {
  if (isRestrictedEnvironment() && status >= 500) {
    return 'Erro Interno do Servidor';
  }
  return err.message || 'Erro Interno do Servidor';
}

/** `details` pode carregar payload de upstream — suprimido junto com a mensagem mascarada em prod/staging. */
function clientSafeDetails(err: Error & { details?: unknown }, status: number): unknown {
  if (isRestrictedEnvironment() && status >= 500) return undefined;
  return err.details;
}

/** Mapeia status HTTP -> `code` estável. Ver o comentário de `ApiErrorCode` acima. */
function codeForStatus(status: number): ApiErrorCode {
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
    case 413:
      return 'PAYLOAD_TOO_LARGE';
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

/**
 * Regra de `retryable` (checklist de contratos do produto): 5xx é falha do servidor/upstream —
 * repetir a mesma requisição pode funcionar (transiente). 408/504 são timeout — também vale
 * repetir. 429 é limite de taxa — repetir vale, só que com backoff (o cliente decide o tempo).
 * Qualquer outro 4xx (validação, autenticação, autorização, conflito, não encontrado) é erro do
 * pedido em si: repetir sem mudar o request só reproduz o mesmo erro.
 */
function isRetryableStatus(status: number): boolean {
  if (status === 408 || status === 429) return true;
  return status >= 500;
}

/** Reaproveita o `x-request-id` já gerado por `observabilityMiddleware` — nunca gera um segundo id. */
function resolveRequestId(req: Request, res: Response): string | undefined {
  const fromObservability = (req as IObservabilityRequest).observability?.requestId;
  if (typeof fromObservability === 'string' && fromObservability) return fromObservability;
  if (Array.isArray(fromObservability) && fromObservability[0]) return fromObservability[0];

  const headerValue = res.getHeader('x-request-id');
  if (typeof headerValue === 'string' && headerValue) return headerValue;

  const rawReqHeader = req.headers['x-request-id'];
  if (typeof rawReqHeader === 'string' && rawReqHeader) return rawReqHeader;
  if (Array.isArray(rawReqHeader) && rawReqHeader[0]) return rawReqHeader[0];

  return undefined;
}

export function sendError(
  req: Request,
  res: Response,
  status: number,
  error: string,
  options?: { code?: ApiErrorCode; details?: unknown; retryable?: boolean },
): void {
  const code = options?.code ?? codeForStatus(status);
  const codeSlug = code.toLowerCase().replace(/_/g, '-');
  const rawInstance = req.originalUrl || req.url || '/';
  const instance = rawInstance.split('?')[0] || '/';

  const body: ApiResponse = {
    success: false,
    error,
    code,
    retryable: options?.retryable ?? isRetryableStatus(status),
    requestId: resolveRequestId(req, res),

    // RFC 7807 Problem Details
    type: `https://api.birthhub360.com/errors/${codeSlug}`,
    title: error,
    status,
    detail: error,
    instance,
  };
  if (options?.details !== undefined) body.details = options.details;

  const accept = req.header?.('accept') ?? req.headers?.accept;
  const acceptsProblemJson = accept?.includes('application/problem+json');
  if (acceptsProblemJson) {
    res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  }

  res.status(status).json(body);
}

export const errorHandler = (
  err: Error & { statusCode?: number; details?: unknown },
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  // requestId incluído aqui de propósito (achado da auditoria de release-readiness,
  // error-resilience): a resposta HTTP abaixo já carrega este mesmo id via `resolveRequestId`,
  // mas a linha de log real (onde o erro e o stack de fato aparecem) não carregava — quebrando a
  // correlação "usuário relatou erro X" → "achar o log correspondente".
  logger.error(
    { err, status: err.statusCode, requestId: resolveRequestId(req, res) },
    'Global error handler',
  );

  if (err instanceof ZodError) {
    sendError(req, res, 400, 'Erro de Validação', {
      code: 'VALIDATION_ERROR',
      details: err.issues,
    });
    return;
  }

  if (err instanceof AppError) {
    const status = sanitizeStatusCode(err.statusCode);
    sendError(req, res, status, clientSafeMessage(err, status), {
      details: clientSafeDetails(err, status),
    });
    return;
  }

  // Rede de segurança: o Postgres recusou o DADO (NUL 22021, escape Unicode inválido 22P05,
  // sintaxe de entrada inválida 22P02, data/hora fora do intervalo 22008) — erro do pedido, não do servidor. A mensagem do banco NÃO
  // é devolvida (pode citar tabela/coluna/valor).
  if (isPostgresInputDataError(err)) {
    sendError(req, res, 400, 'Dados inválidos na requisição.', { code: 'VALIDATION_ERROR' });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    // Contrato de erros do Prisma: rejeição de dado do pedido é 400, ausência
    // é 404, violação de integridade é 409, indisponibilidade transitória do
    // banco é 503 e conflito de transação é 409 retentável. Antes, tudo que
    // não era P2002/P2025 caía em 500 — inclusive entrada inválida que a
    // validação da rota não pegou (valor longo demais, FK inexistente).
    // A mensagem do Prisma nunca é devolvida (cita tabela/coluna/valor).
    const prismaMapping: Record<
      string,
      { status: number; message: string; code: ApiErrorCode; retryable?: boolean }
    > = {
      P2000: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2001: { status: 404, message: 'Registro não encontrado.', code: 'NOT_FOUND' },
      P2002: {
        status: 409,
        message: 'Conflito de Dados: Este registro já existe.',
        code: 'CONFLICT',
      },
      P2003: {
        status: 409,
        message: 'Conflito de Dados: registro relacionado inexistente ou em uso.',
        code: 'CONFLICT',
      },
      P2004: { status: 409, message: 'Conflito de Dados.', code: 'CONFLICT' },
      P2005: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2006: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2007: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2011: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2012: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2013: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2014: { status: 409, message: 'Conflito de Dados.', code: 'CONFLICT' },
      P2015: { status: 404, message: 'Registro não encontrado.', code: 'NOT_FOUND' },
      P2017: {
        status: 422,
        message: 'Registros relacionados não estão conectados.',
        code: 'UNPROCESSABLE_ENTITY',
      },
      P2018: { status: 404, message: 'Registro não encontrado.', code: 'NOT_FOUND' },
      P2019: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2020: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2024: {
        status: 503,
        message: 'Serviço temporariamente indisponível.',
        code: 'SERVICE_UNAVAILABLE',
      },
      P2025: { status: 404, message: 'Registro não encontrado.', code: 'NOT_FOUND' },
      P2028: {
        status: 503,
        message: 'Serviço temporariamente indisponível.',
        code: 'SERVICE_UNAVAILABLE',
      },
      P2029: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2033: { status: 400, message: 'Dados inválidos na requisição.', code: 'VALIDATION_ERROR' },
      P2034: {
        status: 409,
        message: 'Conflito de Dados: tente novamente.',
        code: 'CONFLICT',
        retryable: true,
      },
      P2037: {
        status: 503,
        message: 'Serviço temporariamente indisponível.',
        code: 'SERVICE_UNAVAILABLE',
      },
    };
    const mapped = prismaMapping[err.code];
    if (mapped) {
      sendError(req, res, mapped.status, mapped.message, {
        code: mapped.code,
        retryable: mapped.retryable,
      });
      return;
    }
  }

  // body-parser/multer expõem `status` (413 entity.too.large, 400 entity.parse.failed),
  // não `statusCode` — sem este fallback, payload grande/JSON inválido virava 500 retryable.
  const status = sanitizeStatusCode(err.statusCode ?? (err as { status?: unknown }).status);
  const status = sanitizeStatusCode(
    err.statusCode ?? (err as { status?: unknown }).status,
  );
  sendError(req, res, status, clientSafeMessage(err, status));
};

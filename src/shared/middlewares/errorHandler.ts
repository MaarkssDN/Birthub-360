import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import {
  AppError,
  buildApiErrorBody,
  defaultMessageForStatus,
  resolveRequestId,
  sanitizeStatusCode,
  type ApiErrorCode,
} from '../http/apiError.js';
import type { IObservabilityRequest } from './observability.js';

/**
 * C45 — o formato único de erro (código estável + mensagem pt-BR + RFC 7807,
 * sem ecoar PII/segredo/payload) vive no núcleo puro `src/shared/http/apiError.ts`.
 * Este middleware é a borda Express: classifica Zod/Prisma/Postgres/AppError,
 * mascara 5xx em produção/staging e delega o corpo ao núcleo. Reexports abaixo
 * preservam todos os imports existentes (`AppError`, tipos) sem mudança.
 * Códigos tipados (ex.: 503 CAPABILITY_UNAVAILABLE, BILLING_UNAVAILABLE) são
 * preservados via `new AppError(msg, status, details, code)`.
 */
export { AppError };
export type { ApiErrorCode, ApiResponse } from '../http/apiError.js';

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
  return err.message?.trim() ? err.message : defaultMessageForStatus(status);
}

/** `details` pode carregar payload de upstream — suprimido junto com a mensagem mascarada em prod/staging. */
function clientSafeDetails(err: Error & { details?: unknown }, status: number): unknown {
  if (isRestrictedEnvironment() && status >= 500) return undefined;
  return err.details;
}

function sendError(
  req: Request,
  res: Response,
  status: number,
  error: string,
  options?: { code?: ApiErrorCode; details?: unknown; retryable?: boolean },
): void {
  const body = buildApiErrorBody(status, error, {
    code: options?.code,
    details: options?.details,
    retryable: options?.retryable,
    requestId: resolveRequestId(req as IObservabilityRequest, res),
    instance: req.originalUrl || req.url || '/',
  });
  const accept = req.header?.('accept') ?? req.headers?.accept;
  if (accept?.includes('application/problem+json')) {
    res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  }
  res.status(body.status ?? status).json(body);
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
      // Só path/message/code: `issues` cru pode ecoar o valor recebido (PII/payload).
      details: err.issues.map((issue) => ({
        path: issue.path,
        message: issue.message,
        code: issue.code,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    const status = sanitizeStatusCode(err.statusCode);
    sendError(req, res, status, clientSafeMessage(err, status), {
      code: err.code,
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

  const status = sanitizeStatusCode(err.statusCode);
  sendError(req, res, status, clientSafeMessage(err, status));
};

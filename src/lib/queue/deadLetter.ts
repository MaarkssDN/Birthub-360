import { createHash } from 'node:crypto';
import { logger } from '../logger.js';
import { prisma } from '../prisma.js';
import { maskPiiInText } from '../security/piiMask.js';

const SENSITIVE_KEY = /(authorization|api[-_]?key|token|secret|password|webhook|cookie)/i;
const MAX_STRING_LENGTH = 500;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED_DEPTH]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  // PII em texto livre (CPF/CNPJ/e-mail/telefone) é mascarada de forma irreversível
  // antes de persistir no AuditLog.details da DLQ — payloads de jobs carregam
  // phoneE164/body/e-mail (V-02, ONDA-009-T06 / ONDA-029-T03).
  if (typeof value === 'string') return maskPiiInText(value).slice(0, MAX_STRING_LENGTH);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 100)
        .map(([key, entry]) => [
          key,
          SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitize(entry, depth + 1),
        ]),
    );
  }
  return String(value).slice(0, MAX_STRING_LENGTH);
}

/** Aplica maskPiiInText ao texto final — cobre PII que os replaces de segredo não tocam. */
function sanitizeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return maskPiiInText(
    raw
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:gsk|sk)[_-][A-Za-z0-9_-]{12,}\b/gi, '[REDACTED]')
      .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^"',\s}]+/gi, '$1=[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim(),
  ).slice(0, MAX_STRING_LENGTH);
}

export interface DeadLetterInput {
  queue: string;
  jobId: string | null | undefined;
  jobName: string;
  organizationId?: string | null;
  attemptsMade: number;
  error: unknown;
  data?: unknown;
  /** Correlation/request id propagado pelo produtor quando disponível. */
  correlationId?: string | null;
}

export interface QueueFailureState {
  attempts: number;
  lastError: string;
  failedAt: string;
  correlationId: string | null;
  /** Chave estável para reprocessamento manual idempotente do mesmo failure state. */
  reprocessKey: string;
}

export function buildFailureState(
  input: Pick<
    DeadLetterInput,
    'queue' | 'jobId' | 'jobName' | 'attemptsMade' | 'error' | 'correlationId'
  >,
): QueueFailureState {
  const lastError = sanitizeError(input.error);
  const correlationId = input.correlationId ?? null;
  const stableIdentity = `${input.queue}:${input.jobId ?? input.jobName}:${correlationId ?? 'no-correlation'}`;
  return {
    attempts: input.attemptsMade,
    lastError,
    failedAt: new Date().toISOString(),
    correlationId,
    reprocessKey: createHash('sha256').update(stableIdentity).digest('hex'),
  };
}

/** Sanitização reutilizável (escrita e leitura legada): segredos fora, PII mascarada, truncado. */
export function sanitizeDeadLetterData(value: unknown): unknown {
  return sanitize(value);
}

export type DeadLetterRecordResult =
  | { recorded: true; reprocessKey: string }
  | { recorded: false; reprocessKey: string; reason: 'missing_organization' | 'persist_failed' };

function resolveOrganizationId(input: DeadLetterInput): string | null {
  const direct = input.organizationId?.trim();
  if (direct) return direct;
  if (input.data && typeof input.data === 'object') {
    const data = input.data as Record<string, unknown>;
    for (const key of ['organizationId', 'tenantId']) {
      const value = data[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return null;
}

/**
 * Nunca lança: failure-state não pode transformar a falha original numa segunda falha.
 * Item 27/R22: sem organização resolvível NÃO grava tenantId='' (linha órfã sob RLS,
 * invisível e engolida) — falha honesta em log estruturado + resultado ao chamador.
 */
export async function recordDeadLetter(input: DeadLetterInput): Promise<DeadLetterRecordResult> {
  const failure = buildFailureState(input);
  const organizationId = resolveOrganizationId(input);
  if (!organizationId) {
    logger.error(
      {
        queue: input.queue,
        jobId: input.jobId,
        jobName: input.jobName,
        reprocessKey: failure.reprocessKey,
        reason: 'missing_organization',
      },
      'Dead-letter NÃO registrada: job sem organizationId (tenantId vazio proibido)',
    );
    return { recorded: false, reprocessKey: failure.reprocessKey, reason: 'missing_organization' };
  }
  try {
    await prisma.auditLog.create({
      data: {
        action: 'QUEUE_DEAD_LETTER',
        entity: 'Queue',
        entityId: input.jobId ?? null,
        tenantId: organizationId,
        details: JSON.stringify({
          queue: input.queue,
          jobName: input.jobName,
          attempts: failure.attempts,
          attemptsMade: failure.attempts, // compatibilidade com leitores antigos
          lastError: failure.lastError,
          error: failure.lastError, // compatibilidade com leitores antigos
          failedAt: failure.failedAt,
          correlationId: failure.correlationId,
          reprocessKey: failure.reprocessKey,
          data: input.data !== undefined ? sanitize(input.data) : undefined,
        }),
      },
    });
    return { recorded: true, reprocessKey: failure.reprocessKey };
  } catch (err: any) {
    logger.error(
      { err, queue: input.queue, jobId: input.jobId, reprocessKey: failure.reprocessKey },
      'Falha ao registrar job na dead-letter',
    );
    return { recorded: false, reprocessKey: failure.reprocessKey, reason: 'persist_failed' };
  }
}

export function isFinalAttempt(
  attemptsMade: number,
  attemptsConfigured: number | undefined,
): boolean {
  return attemptsMade >= (attemptsConfigured ?? 1);
}

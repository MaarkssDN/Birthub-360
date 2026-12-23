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
    'queue' | 'jobId' | 'jobName' | 'organizationId' | 'attemptsMade' | 'error' | 'correlationId'
  >,
): QueueFailureState {
  const lastError = sanitizeError(input.error);
  const correlationId = input.correlationId ?? null;
  // A organização entra na identidade: o mesmo jobId/correlationId em tenants
  // distintos são falhas distintas e nunca podem colidir na mesma reprocessKey
  // (B2-15 — isolamento tenant também na idempotência da DLQ).
  const organizationId = input.organizationId?.trim() || 'system';
  const stableIdentity = `${organizationId}:${input.queue}:${input.jobId ?? input.jobName}:${correlationId ?? 'no-correlation'}`;
  return {
    attempts: input.attemptsMade,
    lastError,
    failedAt: new Date().toISOString(),
    correlationId,
    reprocessKey: createHash('sha256').update(stableIdentity).digest('hex'),
  };
}

/**
 * Escopo da DLQ (B2-15): com organização, o registro é do tenant e pode carregar o
 * payload sanitizado para reprocessamento tenant-scoped. Sem organização, o registro
 * é de sistema/global e guarda SOMENTE metadados — nunca o payload do job, que pode
 * conter dados de um tenant e vazaria num scan global sem organização (decisão
 * vigente: scan de DLQ só com metadados globais).
 */
export type DeadLetterScope = 'tenant' | 'system';

export function deadLetterScope(input: Pick<DeadLetterInput, 'organizationId'>): DeadLetterScope {
  return input.organizationId?.trim() ? 'tenant' : 'system';
}

/** Nunca lança: failure-state não pode transformar a falha original numa segunda falha. */
export async function recordDeadLetter(input: DeadLetterInput): Promise<void> {
  const failure = buildFailureState(input);
  const scope = deadLetterScope(input);
  try {
    await prisma.auditLog.create({
      data: {
        // Id determinístico derivado da reprocessKey: evento de falha repetido
        // (worker reiniciado, listener duplicado, replay) não duplica o registro
        // da DLQ — a segunda gravação colide na PK e é tratada como já registrada.
        id: `dlq_${failure.reprocessKey}`,
        action: 'QUEUE_DEAD_LETTER',
        entity: 'Queue',
        entityId: input.jobId ?? null,
        tenantId: input.organizationId?.trim() ?? '',
        details: JSON.stringify({
          queue: input.queue,
          jobName: input.jobName,
          scope,
          attempts: failure.attempts,
          attemptsMade: failure.attempts, // compatibilidade com leitores antigos
          lastError: failure.lastError,
          error: failure.lastError, // compatibilidade com leitores antigos
          failedAt: failure.failedAt,
          correlationId: failure.correlationId,
          reprocessKey: failure.reprocessKey,
          // Payload só em escopo tenant; em escopo system/global, metadados apenas.
          data:
            scope === 'tenant' && input.data !== undefined ? sanitize(input.data) : undefined,
          data: scope === 'tenant' && input.data !== undefined ? sanitize(input.data) : undefined,
        }),
      },
    });
  } catch (err: any) {
    // P2002 = unique violation na PK determinística: este failure state já foi
    // registrado — idempotência cumprida, não é falha nova nem falso sucesso.
    if (err?.code === 'P2002') return;
    logger.error(
      { err, queue: input.queue, jobId: input.jobId },
      'Falha ao registrar job na dead-letter',
    );
  }
}

export function isFinalAttempt(
  attemptsMade: number,
  attemptsConfigured: number | undefined,
): boolean {
  return attemptsMade >= (attemptsConfigured ?? 1);
}

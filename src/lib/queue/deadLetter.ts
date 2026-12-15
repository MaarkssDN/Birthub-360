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

export interface GlobalScanFailureLog {
  event: 'queue_global_scan_dead_letter_unrecorded';
  reason: 'missing_organization';
  queue: string;
  jobId: string | null;
  jobName: string;
  attempts: number;
  correlationId: string | null;
  reprocessKey: string;
  failedAt: string;
  /** Erro original sanitizado — a falha real nunca é escondida pelo log. */
  lastError: string;
  /** Só nomes de campos do payload; nenhum valor (tenant/PII/segredo) entra no log. */
  dataKeys: string[];
  /** Hash do payload já sanitizado, p/ correlação sem expor conteúdo. */
  dataHash: string | null;
}

/**
 * B2-15 (Ivo 24): desenho do scan global sem organização.
 * Sem tenant resolvível não existe DLQ listável honesta (tenant de sistema é
 * decisão de produto pendente — ver docs/queue/dlq-scan-global-sem-organizacao.md).
 * A fatia segura: log estruturado completo e sanitizado. Não esconde a falha
 * (erro/attempts/correlação presentes) e não vaza entre tenants (nenhum valor
 * do payload; só chaves + hash do payload sanitizado).
 */
export function buildGlobalScanFailureLog(input: DeadLetterInput): GlobalScanFailureLog {
  const failure = buildFailureState(input);
  const dataKeys =
    input.data && typeof input.data === 'object' && !Array.isArray(input.data)
      ? Object.keys(input.data as Record<string, unknown>).sort().slice(0, 50)
      : [];
  const dataHash =
    input.data === undefined
      ? null
      : createHash('sha256')
          .update(JSON.stringify(sanitize(input.data)))
          .digest('hex');
  return {
    event: 'queue_global_scan_dead_letter_unrecorded',
    reason: 'missing_organization',
    queue: input.queue,
    jobId: input.jobId ?? null,
    jobName: input.jobName,
    attempts: failure.attempts,
    correlationId: failure.correlationId,
    reprocessKey: failure.reprocessKey,
    failedAt: failure.failedAt,
    lastError: failure.lastError,
    dataKeys,
    dataHash,
  };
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
      buildGlobalScanFailureLog(input),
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

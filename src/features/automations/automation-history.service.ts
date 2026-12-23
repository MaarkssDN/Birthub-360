import { prisma } from '../../lib/prisma.js';
import { sanitizeAuditPayload } from '../../lib/security/auditSanitizer.js';

/**
 * União Clara×Dex do histórico: success/failed + não-execuções estruturadas
 * (duplicado/ciclo/circuit aberto/rate-limit/kill-switch/evento).
 * (duplicado/ciclo nesta pilha; circuit aberto/rate-limit no motor do Dex).
 * Um só `reason` para todos os skips — integração sem tradução.
 */
export type AutomationExecutionStatus =
  | 'success'
  | 'failed'
  | 'skipped_circuit_open'
  | 'skipped_rate_limited'
  | 'skipped_cycle'
  | 'blocked_cycle'
  | 'skipped_duplicate'
  | 'skipped_tenant_mismatch'
  | 'skipped_unsupported_trigger'
  | 'skipped_cap_exceeded'
  | 'skipped_disabled';
  | 'skipped_rate_limited';
export type AutomationExecutionStatus = 'success' | 'failed';

export interface AutomationExecutionHistoryInput {
  automationId: string;
  automationName: string;
  organizationId: string;
  correlationId: string;
  trigger: string;
  entity: string;
  entityId: string;
  action: string;
  actionConfig: unknown;
  status: AutomationExecutionStatus;
  startedAt: Date;
  finishedAt: Date;
  retryCount?: number;
  error?: unknown;
  /**
   * Snapshot sanitizado do `AutomationEvent.data` que disparou esta execução (status/owner/campos
   * derivados como `daysSinceLastInteraction` para regras de estagnação — ver
   * `stagnation-scanner.service.ts`). Sem isto não havia como auditar, depois do fato, COM QUE
   * dado a regra decidiu disparar — só o resultado (sucesso/falha).
   */
  eventData?: unknown;
}

const SENSITIVE_KEY = /(authorization|api[-_]?key|token|secret|password|webhook|cookie)/i;
const MAX_STRING_LENGTH = 500;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED_DEPTH]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 100)
        .map(([key, entry]) => [
          key,
          SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitizeValue(entry, depth + 1),
        ]),
    );
  }
  return String(value).slice(0, MAX_STRING_LENGTH);
}

export function sanitizeAutomationError(error: unknown): string | null {
  if (error == null) return null;
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:gsk|sk)[_-][A-Za-z0-9_-]{12,}\b/gi, '[REDACTED]')
      .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^"',\s}]+/gi, '$1=[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_STRING_LENGTH) || null
  );
}

export const automationHistoryService = {
  async record(input: AutomationExecutionHistoryInput): Promise<void> {
    if (SAMPLED_SKIP_STATUSES.has(input.status)) {
      const fingerprint = skipFingerprint(input);
      const { count, source, expiresAt } = await countSkipOccurrence(fingerprint, input);
      scheduleSkipTail(input, fingerprint, count, source, expiresAt);
      // Tráfego de skip amostrado é o gatilho oportunístico da recuperação de
      // caudas órfãs (processo dono morto); throttled e fora do caminho crítico.
      if (source === 'redis') maybeRecoverExpiredSkipTails();
      if (count !== 1 && count % SKIP_REPLAY_SAMPLE_EVERY !== 0) return;
      // Versões mistas: amostra eleita no fallback em memória pode já existir
      // gravada pela instância antiga no Redis legado (id arbitrário/cuid) —
      // a PK canônica não colidiria. Com Redis, a eleição é única e a amostra
      // antiga em memória já usa o id canônico (bucket), sem esta consulta.
      if (
        source === 'memory' &&
        (await findLegacySkipRecord(
          input,
          fingerprint,
          canonicalSkipWindowEnd(expiresAt),
          false,
          count,
        ))
      ) {
        logger.warn(
          { fingerprint, expiresAt, occurrenceCount: count },
          'Amostra legada de skip já gravada por instância antiga; amostra canônica suprimida.',
        );
        return;
      }
      try {
        await writeHistory(
          input,
          {
            windowSeconds: SKIP_REPLAY_WINDOW_SECONDS,
            sampleEvery: SKIP_REPLAY_SAMPLE_EVERY,
            occurrenceCount: count,
            suppressedSinceLastRecord: count === 1 ? 0 : SKIP_REPLAY_SAMPLE_EVERY - 1,
            source,
            closing: false,
          },
          skipSampleAuditId(fingerprint, expiresAt, count),
        );
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        // Amostra desta janela/contagem já gravada (outra instância em
        // fallback de memória elegeu a mesma contagem, ou restart dentro da
        // janela recontou): a PK determinística deduplicou — não é falha do
        // registro, a linha existe uma única vez.
        logger.warn(
          { fingerprint, expiresAt, occurrenceCount: count },
          'Amostra de skip já gravada; tentativa duplicada deduplicada pela PK.',
        );
      }
      // Corrida simultânea no fallback em memória: amostra legada pode ter
      // commitado depois da consulta prévia — reconcilia removendo a canônica
      // se a legada aparecer. Com Redis a eleição é única e a amostra antiga
      // em memória já usa o id canônico, sem reconciliação.
      if (source === 'memory') {
        await scheduleLegacySkipReconciliation(
          input,
          fingerprint,
          canonicalSkipWindowEnd(expiresAt),
          false,
          count,
        );
      }
      return;
    }
    await writeHistory(input);
  },
    const details = {
      version: 1,
      correlationId: input.correlationId,
      automationName: input.automationName,
      trigger: input.trigger,
      entity: input.entity,
      entityId: input.entityId,
      action: input.action,
      actionConfigSnapshot: sanitizeValue(input.actionConfig),
      eventData: input.eventData !== undefined ? sanitizeValue(input.eventData) : undefined,
      status: input.status,
      retryCount: input.retryCount ?? 0,
      reason: input.reason ?? null,
      error: sanitizeAutomationError(input.error),
      startedAt: input.startedAt.toISOString(),
      finishedAt: input.finishedAt.toISOString(),
      durationMs: Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime()),
    };

  /**
   * Leitura operacional do histórico (governança G4): execuções e não-execuções estruturadas (duplicado, ciclo,
   * circuit aberto, rate-limit) deixam de ser só log — rota tenant-scoped devolve os registros
   * mais recentes da regra, com teto rígido de página.
   */
  async list(
    organizationId: string,
    automationId: string,
    limit = 50,
  ): Promise<Array<Record<string, unknown>>> {
    const take = Math.min(100, Math.max(1, Math.floor(limit) || 50));
    const rows = await prisma.auditLog.findMany({
      where: {
        action: 'AUTOMATION_EXECUTION',
        entity: 'Automation',
        entityId: automationId,
        tenantId: organizationId,
      },
      orderBy: { timestamp: 'desc' },
      take,
    });
    return rows.map((row: { id: string; timestamp: Date; details: string | null }) => {
      let details: Record<string, unknown> = {};
      try {
        details = row.details ? (JSON.parse(row.details) as Record<string, unknown>) : {};
      } catch {
        details = { parseError: true };
      }
      return { id: row.id, createdAt: row.timestamp.toISOString(), ...details };
    });
  },

    await prisma.auditLog.create({
      data: {
        action: 'AUTOMATION_EXECUTION',
        entity: 'Automation',
        entityId: input.automationId,
        tenantId: input.organizationId,
        // Passa pelo choke point global (maskPiiInText + AUDIT_SENSITIVE_KEY) preservando
        // os limites de tamanho/profundidade já aplicados em `sanitizeValue`.
        details: JSON.stringify(sanitizeAuditPayload(details)),
      },
    });
  },
};

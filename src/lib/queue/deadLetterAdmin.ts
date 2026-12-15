import { type JobsOptions, Queue } from 'bullmq';
import { type Request, type Response, Router } from 'express';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { logger } from '../logger.js';
import { prisma } from '../prisma.js';
import { sanitizeDeadLetterData } from './deadLetter.js';
import { GOVERNED_QUEUE_JOB_OPTIONS } from './jobPolicy.js';
import { SCHEDULER_SCAN_DEFAULTS } from './queueDefaults.js';
import { connection, queuesEnabled } from './redis.js';

/**
 * Item 27 (R22) — DLQ operável.
 * Antes: recordDeadLetter gravava AuditLog QUEUE_DEAD_LETTER e ninguém lia/reprocessava.
 * Agora: listar + reprocessar, sempre escopado ao tenant do usuário autenticado,
 * papel ADMIN/GESTOR (requireRole hierárquico), payload sanitizado na leitura
 * (linhas legadas podem conter PII) e reprocesso idempotente por reprocessKey.
 * Sem sucesso falso: fila desconhecida/desabilitada ou payload redigido => erro honesto.
 */

/** Filas reprocessáveis (allowlist — nunca enfileirar em nome arbitrário vindo do banco). */
export const REPROCESSABLE_QUEUES = new Set([
  'leads-enrichment',
  'search-indexing',
  'intelligence-agents',
  'enrichment-queue',
  'enrichment-cascade-queue',
  'knowledge-ingestion-queue',
  'bitrix-sync',
  'bitrix-outbound-sync',
  'bitrix-webhook-inbound',
  'bitrix-drift-scan',
  'bitrix-extraction-purge-queue',
  'external-crm-outbound-sync',
  'sdr-cold-call',
  'checkpointer-prune',
  'news-monitor',
  'swarm-scheduler',
  'critical-mail',
  'batch-reports',
  'whatsapp-command',
  'whatsapp-conversation-signal',
  'whatsapp-followup-queue',
  'cadence-run-scanner',
  'cold-leads-scanner-queue',
  'stagnation-scanner-queue',
  'forecast-snapshot-weekly-queue',
  'copiloto-ia-transcription-queue',
  'auto-anonymize-disqualified-queue',
  'daily-executive-summary-queue',
  'deduplication-queue',
  'weekly-pdf-report-queue',
  'agent-memory-cleanup-queue',
  'win-loss-analysis-queue',
  'landing-lead-retention-queue',
  'account-intelligence-insights',
  'account-intelligence-scheduler',
]);

/**
 * Ressalva 1 da revisão Pina (23): o job de reprocesso herda a política REAL da
 * fila alvo (attempts/backoff/retenção), nunca nasce attempts 1 cru porque a
 * Queue temporária do reprocesso não tinha defaultJobOptions.
 * Fontes conferidas no código (2026-12-12), por grupo:
 * - inline attempts 3: index.ts (leads 5s), search.queue (3s), enrichment (10s),
 *   enrichmentCascade (8s), knowledgeIngestion (10s), copiloto-ia transcribe (10s),
 *   accountIntelligenceScheduler (2s), agent.worker add opts (2s).
 * - outbound attempts 10/backoff 10s: bitrixOutbound.queue, externalCrmOutbound.queue.
 * - attempts 5: bitrixWebhook.queue (5s), segregatedQueues critical-mail (2s);
 *   batch-reports attempts 2/backoff fixo 15s (segregatedQueues).
 * - whatsapp-command attempts 3/backoff 1s (whatsappCommand.queue).
 * - SCHEDULER_SCAN_DEFAULTS (3/60s): bitrixSync, bitrixDriftScan, followUp,
 *   cadenceRun, cold-leads-scanner, deduplication, landingLeadRetention,
 *   agentMemoryCleanup.
 * - attempts 1 DOCUMENTADO (efeito não-idempotente / auto-recorrente):
 *   sdr-cold-call (opts do job agendado), checkpointer-prune e swarm-scheduler
 *   (opts do scheduler), whatsapp-conversation-signal (opts do add, debounce),
 *   weekly-pdf-report, daily-executive-summary, win-loss-analysis e
 *   forecast-snapshot-weekly (defaultJobOptions Parte B).
 * - sem política na definição (news-monitor, stagnation-scanner,
 *   bitrix-extraction-purge, auto-anonymize-disqualified,
 *   account-intelligence-insights): piso GOVERNED_QUEUE_JOB_OPTIONS, nunca
 *   attempts 1 silencioso.
 */
const inline3 = (delay: number): JobsOptions => ({
  attempts: 3,
  backoff: { type: 'exponential', delay },
  removeOnComplete: { age: 24 * 60 * 60 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
});
const OUTBOUND_10: JobsOptions = {
  attempts: 10,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: { age: 24 * 60 * 60 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
};
const ATTEMPTS_1_DOCUMENTED: JobsOptions = {
  attempts: 1,
  removeOnComplete: { age: 24 * 60 * 60 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
};

export const REPROCESS_QUEUE_POLICIES: Record<string, JobsOptions> = {
  'leads-enrichment': inline3(5_000),
  'search-indexing': { ...inline3(3_000), removeOnComplete: { age: 6 * 60 * 60 } },
  'intelligence-agents': inline3(2_000),
  'enrichment-queue': inline3(10_000),
  'enrichment-cascade-queue': inline3(8_000),
  'knowledge-ingestion-queue': inline3(10_000),
  'bitrix-sync': SCHEDULER_SCAN_DEFAULTS,
  'bitrix-outbound-sync': OUTBOUND_10,
  'bitrix-webhook-inbound': {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { age: 24 * 60 * 60 },
    removeOnFail: { age: 7 * 24 * 60 * 60 },
  },
  'bitrix-drift-scan': SCHEDULER_SCAN_DEFAULTS,
  'bitrix-extraction-purge-queue': GOVERNED_QUEUE_JOB_OPTIONS,
  'external-crm-outbound-sync': OUTBOUND_10,
  'sdr-cold-call': ATTEMPTS_1_DOCUMENTED,
  'checkpointer-prune': ATTEMPTS_1_DOCUMENTED,
  'news-monitor': GOVERNED_QUEUE_JOB_OPTIONS,
  'swarm-scheduler': ATTEMPTS_1_DOCUMENTED,
  'critical-mail': {
    attempts: 5,
    backoff: { type: 'exponential', delay: 2_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
  'batch-reports': {
    attempts: 2,
    backoff: { type: 'fixed', delay: 15_000 },
    removeOnComplete: { count: 500 },
    removeOnFail: { age: 3 * 24 * 3600 },
  },
  'whatsapp-command': {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1_000 },
    removeOnComplete: { age: 60 * 60, count: 1_000 },
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
  },
  'whatsapp-conversation-signal': ATTEMPTS_1_DOCUMENTED,
  'whatsapp-followup-queue': SCHEDULER_SCAN_DEFAULTS,
  'cadence-run-scanner': SCHEDULER_SCAN_DEFAULTS,
  'cold-leads-scanner-queue': SCHEDULER_SCAN_DEFAULTS,
  'stagnation-scanner-queue': GOVERNED_QUEUE_JOB_OPTIONS,
  'forecast-snapshot-weekly-queue': ATTEMPTS_1_DOCUMENTED,
  'copiloto-ia-transcription-queue': inline3(10_000),
  'auto-anonymize-disqualified-queue': GOVERNED_QUEUE_JOB_OPTIONS,
  'daily-executive-summary-queue': ATTEMPTS_1_DOCUMENTED,
  'deduplication-queue': SCHEDULER_SCAN_DEFAULTS,
  'weekly-pdf-report-queue': ATTEMPTS_1_DOCUMENTED,
  'agent-memory-cleanup-queue': SCHEDULER_SCAN_DEFAULTS,
  'win-loss-analysis-queue': ATTEMPTS_1_DOCUMENTED,
  'landing-lead-retention-queue': SCHEDULER_SCAN_DEFAULTS,
  'account-intelligence-insights': GOVERNED_QUEUE_JOB_OPTIONS,
  'account-intelligence-scheduler': {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2_000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
};

/** Política da fila alvo; fila fora do mapa cai no piso governed, nunca attempts 1 cru. */
export function resolveReprocessQueuePolicy(queue: string): JobsOptions {
  return REPROCESS_QUEUE_POLICIES[queue] ?? GOVERNED_QUEUE_JOB_OPTIONS;
}

/**
 * Ressalva 2 da Pina — janela de idempotência definida, duas travas juntas:
 * (a) jobId com sufixo da tentativa auditada (dlq-reprocess:<key>:<n>, n = nº de
 *     reprocessos já auditados + 1): segundo reprocesso legítimo sequencial gera
 *     job novo de verdade, mesmo se o anterior falhou e está retido;
 * (b) removeOnComplete imediato (dedup só enquanto o job existe/está ativo) e
 *     removeOnFail 7d (falha retida p/ inspeção/DLQ).
 * Duplo clique simultâneo lê o mesmo n, colide no mesmo jobId e o segundo é
 * deduplicado — e a resposta/auditoria dizem deduplicated, sem sucesso falso.
 */
export function buildReprocessJobOptions(queue: string, jobId: string): JobsOptions {
  return {
    ...resolveReprocessQueuePolicy(queue),
    jobId,
    removeOnComplete: true,
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
  };
}

export interface DeadLetterDetails {
  queue?: string;
  jobName?: string;
  attempts?: number;
  lastError?: string;
  failedAt?: string;
  correlationId?: string | null;
  reprocessKey?: string;
  data?: unknown;
}

export interface DeadLetterEntryView {
  id: string;
  jobId: string | null;
  queue: string | null;
  jobName: string | null;
  attempts: number | null;
  lastError: string | null;
  failedAt: string | null;
  correlationId: string | null;
  reprocessKey: string | null;
  data: unknown;
  reprocessable: boolean;
  timestamp: string;
}

export function parseDeadLetterDetails(details: string | null): DeadLetterDetails {
  if (!details) return {};
  try {
    const parsed = JSON.parse(details) as DeadLetterDetails;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const REDACTED_MARKERS = ['[REDACTED]', '[TRUNCATED_DEPTH]', '_OCULTO]'];

export function containsRedactedData(value: unknown): boolean {
  if (typeof value === 'string') return REDACTED_MARKERS.some((m) => value.includes(m));
  if (Array.isArray(value)) return value.some(containsRedactedData);
  if (value && typeof value === 'object')
    return Object.values(value as Record<string, unknown>).some(containsRedactedData);
  return false;
}

export function toDeadLetterView(row: {
  id: string;
  entityId: string | null;
  details: string | null;
  timestamp: Date;
}): DeadLetterEntryView {
  const d = parseDeadLetterDetails(row.details);
  const data = d.data !== undefined ? sanitizeDeadLetterData(d.data) : undefined;
  return {
    id: row.id,
    jobId: row.entityId,
    queue: d.queue ?? null,
    jobName: d.jobName ?? null,
    attempts: typeof d.attempts === 'number' ? d.attempts : null,
    lastError: d.lastError ? String(sanitizeDeadLetterData(d.lastError)) : null,
    failedAt: d.failedAt ?? null,
    correlationId: d.correlationId ?? null,
    reprocessKey: d.reprocessKey ?? null,
    data,
    reprocessable:
      !!d.queue &&
      REPROCESSABLE_QUEUES.has(d.queue) &&
      d.data !== undefined &&
      !containsRedactedData(d.data),
    timestamp: row.timestamp.toISOString(),
  };
}

type AuditLogClient = Pick<typeof prisma, 'auditLog'>;
export interface EnqueueOutcome {
  deduplicated: boolean;
}
type EnqueueFn = (
  queue: string,
  jobName: string,
  data: unknown,
  jobId: string,
) => Promise<EnqueueOutcome>;

export async function defaultEnqueue(
  queue: string,
  jobName: string,
  data: unknown,
  jobId: string,
): Promise<EnqueueOutcome> {
  if (!queuesEnabled) throw new Error('queues_disabled');
  const q = new Queue(queue, {
    connection,
    defaultJobOptions: resolveReprocessQueuePolicy(queue),
  });
  try {
    const existing = await q.getJob(jobId);
    if (existing) return { deduplicated: true };
    await q.add(jobName, data as Record<string, unknown>, buildReprocessJobOptions(queue, jobId));
    return { deduplicated: false };
  } finally {
    await q.close().catch(() => undefined);
  }
}

export async function listDeadLetters(
  client: AuditLogClient,
  organizationId: string,
  opts: { limit?: number; queue?: string } = {},
): Promise<DeadLetterEntryView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = await client.auditLog.findMany({
    where: { tenantId: organizationId, action: 'QUEUE_DEAD_LETTER', entity: 'Queue' },
    orderBy: { timestamp: 'desc' },
    take: opts.queue ? 200 : limit,
    select: { id: true, entityId: true, details: true, timestamp: true },
  });
  const views = rows.map(toDeadLetterView);
  return (opts.queue ? views.filter((v) => v.queue === opts.queue) : views).slice(0, limit);
}

export type ReprocessResult =
  | { ok: true; jobId: string; queue: string; deduplicated: boolean; reprocessAttempt: number }
  | { ok: false; status: number; error: string };

export async function reprocessDeadLetter(
  client: AuditLogClient,
  organizationId: string,
  actorId: string,
  id: string,
  enqueue: EnqueueFn = defaultEnqueue,
): Promise<ReprocessResult> {
  const row = await client.auditLog.findFirst({
    where: { id, tenantId: organizationId, action: 'QUEUE_DEAD_LETTER', entity: 'Queue' },
    select: { id: true, entityId: true, details: true, timestamp: true },
  });
  if (!row) return { ok: false, status: 404, error: 'dead_letter_not_found' };
  const view = toDeadLetterView(row);
  const details = parseDeadLetterDetails(row.details);
  if (!view.queue || !REPROCESSABLE_QUEUES.has(view.queue))
    return { ok: false, status: 422, error: 'queue_not_reprocessable' };
  if (details.data === undefined) return { ok: false, status: 422, error: 'payload_missing' };
  if (containsRedactedData(details.data))
    return { ok: false, status: 422, error: 'payload_redacted_not_reprocessable' };
  // Payload de outro tenant nunca reprocessa aqui (defesa além do escopo da query).
  const dataOrg = (details.data as Record<string, unknown>)?.organizationId;
  if (typeof dataOrg === 'string' && dataOrg !== organizationId)
    return { ok: false, status: 403, error: 'payload_tenant_mismatch' };

  const priorReprocesses = await client.auditLog.count({
    where: {
      tenantId: organizationId,
      action: 'QUEUE_DEAD_LETTER_REPROCESSED',
      entity: 'Queue',
      details: { contains: `"deadLetterId":"${row.id}"` },
    },
  });
  const reprocessAttempt = priorReprocesses + 1;
  const jobId = `dlq-reprocess:${view.reprocessKey ?? row.id}:${reprocessAttempt}`;
  let outcome: EnqueueOutcome;
  try {
    outcome = await enqueue(
      view.queue,
      view.jobName ?? 'dead-letter-reprocess',
      details.data,
      jobId,
    );
  } catch (err) {
    logger.error({ err, queue: view.queue, deadLetterId: id }, 'Falha ao reprocessar DLQ');
    return { ok: false, status: 503, error: 'enqueue_failed' };
  }
  await client.auditLog.create({
    data: {
      action: outcome.deduplicated
        ? 'QUEUE_DEAD_LETTER_REPROCESS_DEDUPLICATED'
        : 'QUEUE_DEAD_LETTER_REPROCESSED',
      entity: 'Queue',
      entityId: row.entityId,
      actorId,
      tenantId: organizationId,
      details: JSON.stringify({
        deadLetterId: row.id,
        queue: view.queue,
        jobName: view.jobName,
        reprocessKey: view.reprocessKey,
        newJobId: jobId,
        reprocessAttempt,
        deduplicated: outcome.deduplicated,
      }),
    },
  });
  return {
    ok: true,
    jobId,
    queue: view.queue,
    deduplicated: outcome.deduplicated,
    reprocessAttempt,
  };
}

export const deadLetterAdminRouter = Router();
deadLetterAdminRouter.use(requireRole(['ADMIN', 'GESTOR']));

deadLetterAdminRouter.get('/', async (req: Request, res: Response) => {
  const user = (req as unknown as AuthRequest).user;
  const limit = Number.parseInt(String(req.query.limit ?? ''), 10);
  const queue = typeof req.query.queue === 'string' ? req.query.queue : undefined;
  const items = await listDeadLetters(prisma, user.organizationId, {
    limit: Number.isFinite(limit) ? limit : undefined,
    queue,
  });
  res.json({ success: true, items });
});

deadLetterAdminRouter.post('/:id/reprocess', async (req: Request, res: Response) => {
  const user = (req as unknown as AuthRequest).user;
  const result = await reprocessDeadLetter(
    prisma,
    user.organizationId,
    user.id,
    String(req.params.id),
  );
  if (!result.ok) {
    res.status(result.status).json({ success: false, error: result.error });
    return;
  }
  // Deduplicado não é reprocesso novo: 200 + deduplicated:true, nunca 202 disfarçado.
  res.status(result.deduplicated ? 200 : 202).json({
    success: true,
    jobId: result.jobId,
    queue: result.queue,
    deduplicated: result.deduplicated,
    reprocessAttempt: result.reprocessAttempt,
  });
});

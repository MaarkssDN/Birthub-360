import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditCreate = vi.fn();
const auditFindMany = vi.fn();
const auditFindFirst = vi.fn();
const auditCount = vi.fn();

vi.mock('../../prisma.js', () => ({
  prisma: {
    auditLog: {
      create: (...args: unknown[]) => auditCreate(...args),
      findMany: (...args: unknown[]) => auditFindMany(...args),
      findFirst: (...args: unknown[]) => auditFindFirst(...args),
      count: (...args: unknown[]) => auditCount(...args),
    },
  },
}));
vi.mock('../../logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('../redis.js', () => ({ connection: {}, queuesEnabled: false }));
vi.mock('../metrics.js', () => ({ registerQueueForMetrics: vi.fn() }));

import { sanitizeJobForTenant } from '../../../bootstrap/bullBoard.js';
import { logger } from '../../logger.js';
import {
  buildGlobalScanFailureLog,
  recordDeadLetter,
  sanitizeDeadLetterData,
} from '../deadLetter.js';
import {
  buildReprocessJobOptions,
  containsRedactedData,
  listDeadLetters,
  REPROCESS_QUEUE_POLICIES,
  REPROCESSABLE_QUEUES,
  reprocessDeadLetter,
  resolveReprocessQueuePolicy,
  toDeadLetterView,
} from '../deadLetterAdmin.js';
import { GOVERNED_QUEUE_JOB_OPTIONS } from '../jobPolicy.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../queueDefaults.js';
import { sanitizeWhatsAppDlqEntry } from '../whatsappCommand.queue.js';

const row = (details: object, id = 'dlq1') => ({
  id,
  entityId: 'job1',
  details: JSON.stringify(details),
  timestamp: new Date('2026-12-11T10:00:00Z'),
});

beforeEach(() => {
  vi.clearAllMocks();
  auditCount.mockResolvedValue(0);
});

describe('recordDeadLetter (item 27/R22)', () => {
  it('sem organizationId: não grava tenantId vazio, falha honesta', async () => {
    const result = await recordDeadLetter({
      queue: 'q',
      jobId: '1',
      jobName: 'j',
      attemptsMade: 3,
      error: new Error('boom'),
      data: { leadId: 'l1' },
    });
    expect(result).toMatchObject({ recorded: false, reason: 'missing_organization' });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('resolve organizationId do payload e grava escopado', async () => {
    auditCreate.mockResolvedValue({});
    const result = await recordDeadLetter({
      queue: 'q',
      jobId: '1',
      jobName: 'j',
      attemptsMade: 3,
      error: new Error('boom'),
      data: { organizationId: 'org1', leadId: 'l1' },
    });
    expect(result.recorded).toBe(true);
    expect(auditCreate.mock.calls[0][0].data.tenantId).toBe('org1');
  });

  it('B2-15 scan global sem org: log completo, sanitizado, sem vazar tenant/payload', async () => {
    const result = await recordDeadLetter({
      queue: 'global-scan',
      jobId: 'scan-1',
      jobName: 'scan',
      attemptsMade: 2,
      error: new Error('falha real do scan Bearer abcdefghijklmnop'),
      correlationId: 'corr-1',
      data: { leadId: 'lead-de-outro-tenant', email: 'a@b.com', token: 'segredo' },
    });
    expect(result).toMatchObject({ recorded: false, reason: 'missing_organization' });
    expect(auditCreate).not.toHaveBeenCalled();
    const logged = vi.mocked(logger.error).mock.calls[0][0] as Record<string, unknown>;
    // Não esconde a falha real:
    expect(logged).toMatchObject({
      event: 'queue_global_scan_dead_letter_unrecorded',
      reason: 'missing_organization',
      queue: 'global-scan',
      jobId: 'scan-1',
      attempts: 2,
      correlationId: 'corr-1',
    });
    expect(String(logged.lastError)).toContain('falha real do scan');
    expect(logged.dataKeys).toEqual(['email', 'leadId', 'token']);
    expect(typeof logged.dataHash).toBe('string');
    // Não vaza valor de tenant/PII/segredo:
    const serialized = JSON.stringify(logged);
    expect(serialized).not.toContain('lead-de-outro-tenant');
    expect(serialized).not.toContain('a@b.com');
    expect(serialized).not.toContain('segredo');
    expect(serialized).not.toContain('abcdefghijklmnop');
  });

  it('B2-15 buildGlobalScanFailureLog sem payload: dataHash null, erro preservado', () => {
    const log = buildGlobalScanFailureLog({
      queue: 'q',
      jobId: null,
      jobName: 'j',
      attemptsMade: 1,
      error: 'boom',
    });
    expect(log.dataHash).toBeNull();
    expect(log.dataKeys).toEqual([]);
    expect(log.lastError).toBe('boom');
  });

  it('sanitiza segredo e PII', () => {
    const out = JSON.stringify(
      sanitizeDeadLetterData({ token: 'abc', email: 'a@b.com', text: 'oi 11987654321' }),
    );
    expect(out).not.toContain('abc');
    expect(out).not.toContain('a@b.com');
    expect(out).not.toContain('11987654321');
  });
});

describe('listar/reprocessar DLQ', () => {
  it('lista escopado ao tenant e sanitiza legado', async () => {
    auditFindMany.mockResolvedValue([
      row({ queue: 'leads-enrichment', jobName: 'x', data: { email: 'a@b.com' } }),
    ]);
    const items = await listDeadLetters({ auditLog: { findMany: auditFindMany } } as never, 'org1');
    expect(auditFindMany.mock.calls[0][0].where.tenantId).toBe('org1');
    expect(JSON.stringify(items)).not.toContain('a@b.com');
  });

  it('reprocessa idempotente e audita', async () => {
    auditFindFirst.mockResolvedValue(
      row({
        queue: 'leads-enrichment',
        jobName: 'enrich',
        reprocessKey: 'rk1',
        data: { organizationId: 'org1', leadId: 'l1' },
      }),
    );
    auditCreate.mockResolvedValue({});
    const enqueue = vi.fn().mockResolvedValue({ deduplicated: false });
    const client = {
      auditLog: { findFirst: auditFindFirst, create: auditCreate, count: auditCount },
    } as never;
    const result = await reprocessDeadLetter(client, 'org1', 'user1', 'dlq1', enqueue);
    expect(result).toEqual({
      ok: true,
      jobId: 'dlq-reprocess:rk1:1',
      queue: 'leads-enrichment',
      deduplicated: false,
      reprocessAttempt: 1,
    });
    expect(enqueue).toHaveBeenCalledWith(
      'leads-enrichment',
      'enrich',
      { organizationId: 'org1', leadId: 'l1' },
      'dlq-reprocess:rk1:1',
    );
    expect(auditCreate.mock.calls[0][0].data.action).toBe('QUEUE_DEAD_LETTER_REPROCESSED');
  });

  it('recusa payload redigido, fila desconhecida e outro tenant', async () => {
    const enqueue = vi.fn();
    const client = {
      auditLog: { findFirst: auditFindFirst, create: auditCreate, count: auditCount },
    } as never;
    auditFindFirst.mockResolvedValue(
      row({ queue: 'leads-enrichment', data: { token: '[REDACTED]' } }),
    );
    expect(await reprocessDeadLetter(client, 'org1', 'u', 'x', enqueue)).toMatchObject({
      status: 422,
      error: 'payload_redacted_not_reprocessable',
    });
    auditFindFirst.mockResolvedValue(row({ queue: 'fila-inventada', data: {} }));
    expect(await reprocessDeadLetter(client, 'org1', 'u', 'x', enqueue)).toMatchObject({
      status: 422,
    });
    auditFindFirst.mockResolvedValue(
      row({ queue: 'leads-enrichment', data: { organizationId: 'org2' } }),
    );
    expect(await reprocessDeadLetter(client, 'org1', 'u', 'x', enqueue)).toMatchObject({
      status: 403,
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('view marca reprocessable só com fila conhecida e payload íntegro', () => {
    expect(
      toDeadLetterView(row({ queue: 'leads-enrichment', data: { leadId: 'l' } })).reprocessable,
    ).toBe(true);
    expect(containsRedactedData({ a: '[REDACTED]' })).toBe(true);
  });
});

describe('ressalva 1 Pina — política da fila alvo no reprocesso', () => {
  it('mapa cobre exatamente as 35 filas da allowlist', () => {
    expect(Object.keys(REPROCESS_QUEUE_POLICIES).sort()).toEqual([...REPROCESSABLE_QUEUES].sort());
  });
  it('opts por grupo: outbound 10, whatsapp 3/1s, scan, attempts 1 documentado, piso governed', () => {
    expect(buildReprocessJobOptions('bitrix-outbound-sync', 'j')).toMatchObject({
      attempts: 10,
      backoff: { type: 'exponential', delay: 10_000 },
      jobId: 'j',
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
    });
    expect(resolveReprocessQueuePolicy('whatsapp-command')).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 1_000 },
    });
    expect(resolveReprocessQueuePolicy('deduplication-queue')).toBe(SCHEDULER_SCAN_DEFAULTS);
    expect(resolveReprocessQueuePolicy('sdr-cold-call').attempts).toBe(1);
    expect(resolveReprocessQueuePolicy('weekly-pdf-report-queue').attempts).toBe(1);
    // sem política na definição e fila fora do mapa: piso governed, nunca attempts 1 cru
    expect(resolveReprocessQueuePolicy('news-monitor')).toBe(GOVERNED_QUEUE_JOB_OPTIONS);
    expect(resolveReprocessQueuePolicy('fila-futura').attempts).toBe(3);
  });
});

describe('ressalva 2 Pina — janela de idempotência do reprocesso', () => {
  const setup = () => {
    auditFindFirst.mockResolvedValue(
      row({
        queue: 'leads-enrichment',
        jobName: 'enrich',
        reprocessKey: 'rk1',
        data: { organizationId: 'org1', leadId: 'l1' },
      }),
    );
    auditCreate.mockResolvedValue({});
    return {
      auditLog: { findFirst: auditFindFirst, create: auditCreate, count: auditCount },
    } as never;
  };

  it('segundo reprocesso legítimo (já houve 1 auditado) enfileira job novo :2', async () => {
    const client = setup();
    auditCount.mockResolvedValue(1);
    const enqueue = vi.fn().mockResolvedValue({ deduplicated: false });
    const result = await reprocessDeadLetter(client, 'org1', 'user1', 'dlq1', enqueue);
    expect(result).toMatchObject({
      ok: true,
      jobId: 'dlq-reprocess:rk1:2',
      deduplicated: false,
      reprocessAttempt: 2,
    });
    expect(auditCreate.mock.calls[0][0].data.action).toBe('QUEUE_DEAD_LETTER_REPROCESSED');
  });

  it('duplo clique simultâneo: mesmo jobId, segundo deduplicado honesto sem auditoria falsa', async () => {
    const client = setup();
    const seen = new Set<string>();
    const enqueue = vi.fn(async (_q: string, _n: string, _d: unknown, jobId: string) => {
      if (seen.has(jobId)) return { deduplicated: true };
      seen.add(jobId);
      return { deduplicated: false };
    });
    const [a, b] = await Promise.all([
      reprocessDeadLetter(client, 'org1', 'user1', 'dlq1', enqueue),
      reprocessDeadLetter(client, 'org1', 'user1', 'dlq1', enqueue),
    ]);
    expect([a, b].filter((r) => r.ok && !r.deduplicated)).toHaveLength(1);
    expect([a, b].filter((r) => r.ok && r.deduplicated)).toHaveLength(1);
    const actions = auditCreate.mock.calls.map((c) => c[0].data.action).sort();
    expect(actions).toEqual([
      'QUEUE_DEAD_LETTER_REPROCESSED',
      'QUEUE_DEAD_LETTER_REPROCESS_DEDUPLICATED',
    ]);
  });
});

describe('WhatsApp DLQ sem texto claro', () => {
  it('hash de número/texto, sem PII em claro', () => {
    const stored = sanitizeWhatsAppDlqEntry({
      originalJobId: 'j1',
      jobName: 'send',
      organizationId: 'org1',
      correlationId: 'c1',
      attemptsMade: 3,
      reason: 'permanent',
      errorMessage: 'falha 5511987654321',
      failedAt: '2026-12-11T10:00:00Z',
      command: {
        type: 'send',
        organizationId: 'org1',
        correlationId: 'c1',
        number: '5511987654321',
        text: 'mensagem secreta',
        context: { leadId: 'l1', email: 'a@b.com' },
      },
    });
    const json = JSON.stringify(stored);
    expect(json).not.toContain('5511987654321');
    expect(json).not.toContain('mensagem secreta');
    expect(json).not.toContain('a@b.com');
    expect(stored.command.textLength).toBe('mensagem secreta'.length);
    expect(stored.command.numberHash).toHaveLength(64);
  });
});

describe('BullBoard fail-closed', () => {
  it('outra org, sem org ou sem contexto: payload redigido', () => {
    for (const [job, tenant] of [
      [{ data: { organizationId: 'org2', secret: 'x' } }, 'org1'],
      [{ data: { leadId: 'l' } }, 'org1'],
      [{ data: { organizationId: 'org1' } }, undefined],
    ] as const) {
      expect(sanitizeJobForTenant(job, tenant).data._redacted).toBe(true);
    }
  });
  it('mesmo tenant: payload sanitizado', () => {
    const out = sanitizeJobForTenant({ data: { organizationId: 'org1', token: 'abc' } }, 'org1');
    expect(JSON.stringify(out)).not.toContain('abc');
  });
});

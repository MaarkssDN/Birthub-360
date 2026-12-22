import { beforeEach, describe, expect, it, vi } from 'vitest';

// Restart perde o cleanup diferido em memória (timers/Map do processo): o
// descritor durável no AuditLog (sem schema novo) é o que permite a um
// processo novo liberar claim/estornar cota após a outage. Estes testes
// simulam o restart limpando o estado em memória e recuperando só do
// descritor persistido.

const mocks = vi.hoisted(() => ({
  auditRows: new Map<string, any>(),
  redisValues: new Map<string, string>(),
  quotaMembers: new Set<string>(),
  redisDown: false,
  findManyCalls: 0,
  organizations: ['org-1', 'org-2'],
  lockAcquired: true,
  failOrganizationId: null as string | null,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    organization: {
      findMany: vi.fn(async () => mocks.organizations.map((id) => ({ id }))),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        if (mocks.auditRows.has(data.id)) {
          const err: any = new Error('Unique constraint failed');
          err.code = 'P2002';
          throw err;
        }
        mocks.auditRows.set(data.id, { ...data, timestamp: new Date() });
        return data;
      }),
      findMany: vi.fn(async ({ where, take, orderBy, cursor, skip }: any) => {
        mocks.findManyCalls += 1;
        if (mocks.failOrganizationId === where.tenantId) throw new Error('db tenant falhou');
        const matches = (row: any, clause: any): boolean =>
          (!clause.tenantId || row.tenantId === clause.tenantId) &&
          (!clause.entity || row.entity === clause.entity) &&
          (!clause.action ||
            (typeof clause.action === 'string'
              ? row.action === clause.action
              : clause.action.in.includes(row.action))) &&
          (!clause.id?.in || clause.id.in.includes(row.id)) &&
          (!clause.timestamp?.gte || row.timestamp >= clause.timestamp.gte) &&
          (!clause.timestamp?.lt || row.timestamp < clause.timestamp.lt) &&
          (!clause.OR || clause.OR.some((orClause: any) => matches(row, orClause)));
        const sorted = [...mocks.auditRows.values()]
          .filter((row) => matches(row, where))
          .sort((a, b) =>
            orderBy?.timestamp === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp,
          );
        const start = cursor ? sorted.findIndex((row) => row.id === cursor.id) + (skip ?? 0) : 0;
        return sorted.slice(start, start + take);
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        const existed = mocks.auditRows.delete(where.id);
        return { count: existed ? 1 : 0 };
      }),
    },
  },
}));

vi.mock('@/lib/queue/distributedLock', () => ({
  acquireDistributedLock: vi.fn(async () => ({
    runId: 'run-1',
    acquired: mocks.lockAcquired,
    reason: mocks.lockAcquired ? 'acquired' : 'contended',
    renew: vi.fn(async () => true),
    release: vi.fn(async () => undefined),
  })),
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/queue/redis', () => ({
  redisConfigured: true,
  cacheConnection: {
    eval: vi.fn(async (_script: string, _numKeys: number, key: string, token: string) => {
      if (mocks.redisDown) throw new Error('ECONNRESET');
      if (!mocks.redisValues.has(key)) return -1;
      if (mocks.redisValues.get(key) !== token) return 0;
      mocks.redisValues.delete(key);
      return 1;
    }),
    zrem: vi.fn(async (_key: string, member: string) => {
      if (mocks.redisDown) throw new Error('ECONNRESET');
      return mocks.quotaMembers.delete(member) ? 1 : 0;
    }),
  },
}));

import {
  automationCleanupProcessInfo,
  automationCleanupPurgeInventoryAgeSeconds,
  automationCleanupPurgeInventoryLastTimestampSeconds,
  automationCleanupPurgeInventoryPrunedTimestampSeconds,
  automationCleanupPurgeInventoryRows,
  registerAutomationCleanupOtelMetrics,
} from '../automation-cleanup-metrics.js';
import {
  __resetAutomationCleanupRecoveryForTests,
  inventoryAutomationCleanupPurgeCandidates,
  inventoryExpiredAutomationCleanups,
  maybeRecoverPendingAutomationCleanups,
  persistPendingAutomationCleanup,
  recoverPendingAutomationCleanups,
  runAutomationCleanupRecoverySweep,
  startAutomationCleanupRecoveryScheduler,
} from '../automation-cleanup-recovery.service.js';
import { buildAutomationClaimToken } from '../automation-idempotency.service.js';
import { __resetDeferredAutomationRedisCleanupsForTests } from '../automation-redis-retry.js';

const descriptor = {
  organizationId: 'org-1',
  automationId: 'auto-1',
  correlationId: 'corr-1',
  idempotencyKey: 'a'.repeat(64),
  claimDeferred: true,
  quotaDeferred: true,
  quotaMember: 'corr-1',
};

describe('automation cleanup recovery (restart)', () => {
  beforeEach(() => {
    mocks.auditRows.clear();
    mocks.redisValues.clear();
    mocks.quotaMembers.clear();
    mocks.redisDown = false;
    mocks.findManyCalls = 0;
    mocks.organizations = ['org-1', 'org-2'];
    mocks.lockAcquired = true;
    mocks.failOrganizationId = null;
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();
    mocks.redisValues.set(
      `automation:trigger:${descriptor.idempotencyKey}`,
      buildAutomationClaimToken(descriptor.correlationId, descriptor.idempotencyKey),
    );
    mocks.quotaMembers.add('corr-1');
  });

  it('descritor persistido sobrevive ao restart: processo novo libera claim, estorna cota e marca resolução append-only', async () => {
    await expect(persistPendingAutomationCleanup(descriptor)).resolves.toBe(true);
    // Restart: timers/Map em memória somem; só o descritor durável resta.
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();

    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(1);
    expect(mocks.redisValues.size).toBe(0);
    expect(mocks.quotaMembers.size).toBe(0);
    expect([...mocks.auditRows.values()].map((r) => r.action).sort()).toEqual([
      'AUTOMATION_CLEANUP_PENDING',
      'AUTOMATION_CLEANUP_RESOLVED',
    ]);
    // Segunda varredura é no-op (idempotente).
    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(0);
  });

  it('persistir o mesmo cleanup duas vezes é idempotente (PK determinística)', async () => {
    await persistPendingAutomationCleanup(descriptor);
    await expect(persistPendingAutomationCleanup(descriptor)).resolves.toBe(true);
    expect(mocks.auditRows.size).toBe(1);
  });

  it('Redis ainda fora na recuperação: descritor fica para a próxima varredura', async () => {
    await persistPendingAutomationCleanup(descriptor);
    mocks.redisDown = true;
    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(0);
    expect(mocks.auditRows.size).toBe(1);
    expect(mocks.redisValues.size).toBe(1);

    mocks.redisDown = false;
    __resetDeferredAutomationRedisCleanupsForTests();
    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(1);
    expect([...mocks.auditRows.values()].map((r) => r.action).sort()).toEqual([
      'AUTOMATION_CLEANUP_PENDING',
      'AUTOMATION_CLEANUP_RESOLVED',
    ]);
  });

  it('claim de outro processo nunca é apagado pela recuperação', async () => {
    mocks.redisValues.set(`automation:trigger:${descriptor.idempotencyKey}`, 'outro-processo');
    await persistPendingAutomationCleanup({ ...descriptor, quotaDeferred: false });
    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(0);
    expect(mocks.redisValues.get(`automation:trigger:${descriptor.idempotencyKey}`)).toBe(
      'outro-processo',
    );
  });

  it('recuperação oportunística é throttled por tenant', async () => {
    await persistPendingAutomationCleanup(descriptor);
    await maybeRecoverPendingAutomationCleanups('org-1');
    await maybeRecoverPendingAutomationCleanups('org-1');
    expect(mocks.findManyCalls).toBe(2);
    expect([...mocks.auditRows.values()].map((r) => r.action).sort()).toEqual([
      'AUTOMATION_CLEANUP_PENDING',
      'AUTOMATION_CLEANUP_RESOLVED',
    ]);
  });
});

describe('automation cleanup recovery sem tráfego do tenant', () => {
  beforeEach(() => {
    mocks.auditRows.clear();
    mocks.redisValues.clear();
    mocks.quotaMembers.clear();
    mocks.redisDown = false;
    mocks.findManyCalls = 0;
    mocks.organizations = ['org-1', 'org-2'];
    mocks.lockAcquired = true;
    mocks.failOrganizationId = null;
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();
    mocks.redisValues.set(
      `automation:trigger:${descriptor.idempotencyKey}`,
      buildAutomationClaimToken(descriptor.correlationId, descriptor.idempotencyKey),
    );
    mocks.quotaMembers.add('corr-1');
  });
  it('varredura global descobre organizações e recupera tenant sem evento', async () => {
    await persistPendingAutomationCleanup(descriptor);
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();

    await expect(runAutomationCleanupRecoverySweep()).resolves.toMatchObject({
      executed: true,
      organizations: 2,
      resolved: 1,
      failures: 0,
    });
    expect(mocks.redisValues.size).toBe(0);
    expect(mocks.quotaMembers.size).toBe(0);
  });

  it('falha em um tenant não impede recuperar os demais', async () => {
    mocks.failOrganizationId = 'org-1';
    await persistPendingAutomationCleanup({ ...descriptor, organizationId: 'org-2' });

    await expect(runAutomationCleanupRecoverySweep()).resolves.toMatchObject({
      executed: true,
      organizations: 2,
      resolved: 1,
      failures: 1,
    });
  });

  it('trava contended não varre em duplicidade', async () => {
    mocks.lockAcquired = false;
    await persistPendingAutomationCleanup(descriptor);

    await expect(runAutomationCleanupRecoverySweep()).resolves.toMatchObject({
      executed: false,
      resolved: 0,
    });
    expect(mocks.redisValues.size).toBe(1);
  });

  it('agendador roda já, repete sem sobrepor e para', async () => {
    vi.useFakeTimers();
    let calls = 0;
    let release!: () => void;
    const runSweep = vi.fn(async () => {
      calls += 1;
      if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
      return {
        executed: true,
        organizations: 0,
        resolved: 0,
        expired: 0,
        purgeCandidates: 0,
        prunedTenants: 0,
        failures: 0,
      };
    });
    const stop = startAutomationCleanupRecoveryScheduler({ intervalMs: 1_000, runSweep });
    const stopAgain = startAutomationCleanupRecoveryScheduler({ intervalMs: 1_000, runSweep });
    expect(runSweep).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(runSweep).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runSweep).toHaveBeenCalledTimes(2);
    stop();
    stopAgain();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(runSweep).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('automation cleanup recovery retenção append-only', () => {
  beforeEach(() => {
    mocks.auditRows.clear();
    mocks.redisValues.clear();
    mocks.quotaMembers.clear();
    mocks.redisDown = false;
    mocks.findManyCalls = 0;
    mocks.organizations = ['org-1', 'org-2'];
    mocks.lockAcquired = true;
    mocks.failOrganizationId = null;
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();
  });

  it('descritor declara classe de retenção e expiração operacional de recuperação', async () => {
    const now = Date.parse('2026-12-19T12:00:00.000Z');
    await persistPendingAutomationCleanup(descriptor, now);
    const [row] = [...mocks.auditRows.values()];
    expect(JSON.parse(row.details)).toMatchObject({
      retentionClass: 'automation-cleanup-ephemeral',
      recoveryExpiresAt: '2026-12-19T13:05:00.000Z',
    });
  });

  it('resolução de lote grava um marcador agregado, não um por descritor', async () => {
    for (const suffix of ['1', '2', '3']) {
      const cleanup = {
        ...descriptor,
        correlationId: `corr-${suffix}`,
        idempotencyKey: suffix.repeat(64),
        quotaMember: `corr-${suffix}`,
      };
      mocks.redisValues.set(
        `automation:trigger:${cleanup.idempotencyKey}`,
        buildAutomationClaimToken(cleanup.correlationId, cleanup.idempotencyKey),
      );
      mocks.quotaMembers.add(cleanup.quotaMember);
      await persistPendingAutomationCleanup(cleanup);
    }

    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(3);
    const resolvedRows = [...mocks.auditRows.values()].filter(
      (row) => row.action === 'AUTOMATION_CLEANUP_RESOLVED',
    );
    expect(resolvedRows).toHaveLength(1);
    const details = JSON.parse(resolvedRows[0].details);
    expect(details.retentionClass).toBe('automation-cleanup-ephemeral');
    expect(details.descriptorIds).toHaveLength(3);
    expect(details.correlationId).toBeUndefined();
    expect(details.retentionEligibleAfter).toEqual(expect.any(String));

    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(0);
    expect(
      [...mocks.auditRows.values()].filter((row) => row.action === 'AUTOMATION_CLEANUP_RESOLVED'),
    ).toHaveLength(1);
  });

  it('marcador resolvido legado por descritor continua honrado', async () => {
    await persistPendingAutomationCleanup(descriptor);
    const [pending] = [...mocks.auditRows.values()];
    const markerId = `cleanup_resolved_${pending.id.replace(/^cleanup_/, '')}`;
    mocks.auditRows.set(markerId, {
      id: markerId,
      tenantId: 'org-1',
      action: 'AUTOMATION_CLEANUP_RESOLVED',
      entity: 'Automation',
      entityId: 'auto-1',
      details: JSON.stringify({ descriptorId: pending.id, correlationId: 'corr-1' }),
      timestamp: new Date(),
    });

    await expect(recoverPendingAutomationCleanups('org-1')).resolves.toBe(0);
    expect(mocks.auditRows.size).toBe(2);
  });

  it('pending fora da janela ganha marcador terminal expirado agregado e idempotente', async () => {
    const now = Date.parse('2026-12-19T12:00:00.000Z');
    for (const suffix of ['old-1', 'old-2']) {
      mocks.auditRows.set(`cleanup_${suffix}`, {
        id: `cleanup_${suffix}`,
        tenantId: 'org-1',
        action: 'AUTOMATION_CLEANUP_PENDING',
        entity: 'Automation',
        entityId: 'auto-1',
        details: JSON.stringify({ correlationId: suffix }),
        timestamp: new Date(now - 2 * 60 * 60 * 1000),
      });
    }
    await persistPendingAutomationCleanup(descriptor, now);
    for (const row of mocks.auditRows.values()) {
      if (row.action === 'AUTOMATION_CLEANUP_PENDING' && !row.id.includes('old')) {
        row.timestamp = new Date(now);
      }
    }

    await expect(inventoryExpiredAutomationCleanups('org-1', now)).resolves.toBe(2);
    const expiredRows = [...mocks.auditRows.values()].filter(
      (row) => row.action === 'AUTOMATION_CLEANUP_EXPIRED',
    );
    expect(expiredRows).toHaveLength(1);
    expect(JSON.parse(expiredRows[0].details)).toMatchObject({
      retentionClass: 'automation-cleanup-ephemeral',
      descriptorIds: ['cleanup_old-1', 'cleanup_old-2'],
    });

    await expect(inventoryExpiredAutomationCleanups('org-1', now)).resolves.toBe(0);
    expect(
      [...mocks.auditRows.values()].filter((row) => row.action === 'AUTOMATION_CLEANUP_EXPIRED'),
    ).toHaveLength(1);
  });

  it('lote recente já terminal não bloqueia descritor novo atrás dele', async () => {
    const now = Date.now();
    const terminalIds: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      const id = `cleanup_done-${i}`;
      terminalIds.push(id);
      mocks.auditRows.set(id, {
        id,
        tenantId: 'org-1',
        action: 'AUTOMATION_CLEANUP_PENDING',
        entity: 'Automation',
        entityId: 'auto-1',
        details: JSON.stringify({ correlationId: id }),
        timestamp: new Date(now - 60 * 60 * 1000 + i),
      });
    }
    mocks.auditRows.set('cleanup_resolved_batch_seed', {
      id: 'cleanup_resolved_batch_seed',
      tenantId: 'org-1',
      action: 'AUTOMATION_CLEANUP_RESOLVED',
      entity: 'Automation',
      entityId: null,
      details: JSON.stringify({ descriptorIds: terminalIds }),
      timestamp: new Date(now - 59 * 60 * 1000),
    });
    mocks.redisValues.set(
      `automation:trigger:${descriptor.idempotencyKey}`,
      buildAutomationClaimToken(descriptor.correlationId, descriptor.idempotencyKey),
    );
    mocks.quotaMembers.add('corr-1');
    await persistPendingAutomationCleanup(descriptor, now);

    await expect(recoverPendingAutomationCleanups('org-1', now)).resolves.toBe(1);
    expect(mocks.redisValues.size).toBe(0);
  });

  it('varredura inventaria expirados com throttle, mas drena lote cheio na cadência seguinte', async () => {
    const now = Date.now();
    const insertOld = (id: string) =>
      mocks.auditRows.set(id, {
        id,
        tenantId: 'org-1',
        action: 'AUTOMATION_CLEANUP_PENDING',
        entity: 'Automation',
        entityId: 'auto-1',
        details: JSON.stringify({ correlationId: id }),
        timestamp: new Date(now - 2 * 60 * 60 * 1000),
      });
    for (let i = 0; i < 101; i += 1) insertOld(`cleanup_old-${i}`);

    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({ expired: 100 });
    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({ expired: 1 });

    insertOld('cleanup_old-late');
    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({ expired: 0 });
  });
});

describe('automation cleanup lineage/expurgo (inventário somente-leitura)', () => {
  beforeEach(() => {
    mocks.auditRows.clear();
    mocks.redisValues.clear();
    mocks.quotaMembers.clear();
    mocks.redisDown = false;
    mocks.findManyCalls = 0;
    mocks.organizations = ['org-1', 'org-2'];
    mocks.lockAcquired = true;
    mocks.failOrganizationId = null;
    __resetDeferredAutomationRedisCleanupsForTests();
    __resetAutomationCleanupRecoveryForTests();
  });

  const HOUR = 60 * 60 * 1000;
  const seed = (row: any) => mocks.auditRows.set(row.id, row);
  const pendingRow = (id: string, ts: number, extra: any = {}) => ({
    id,
    tenantId: 'org-1',
    action: 'AUTOMATION_CLEANUP_PENDING',
    entity: 'Automation',
    entityId: 'auto-1',
    details: JSON.stringify({
      correlationId: id,
      retentionClass: 'automation-cleanup-ephemeral',
      recoveryExpiresAt: new Date(ts + 65 * 60 * 1000).toISOString(),
      ...extra,
    }),
    timestamp: new Date(ts),
  });
  const markerRow = (
    id: string,
    ts: number,
    details: any,
    action = 'AUTOMATION_CLEANUP_RESOLVED',
  ) => ({
    id,
    tenantId: 'org-1',
    action,
    entity: 'Automation',
    entityId: null,
    details: typeof details === 'string' ? details : JSON.stringify(details),
    timestamp: new Date(ts),
  });

  it('só par descritor+marcador terminal completo e vencido é candidato; resto fica classificado', async () => {
    const now = Date.parse('2026-12-19T12:00:00.000Z');
    // Elegível agregado.
    seed(pendingRow('cleanup_agg', now - 3 * HOUR));
    seed(
      markerRow('cleanup_resolved_batch_agg', now - 2 * HOUR, {
        descriptorIds: ['cleanup_agg'],
        retentionClass: 'automation-cleanup-ephemeral',
        retentionEligibleAfter: new Date(now - 2 * HOUR).toISOString(),
      }),
    );
    // Elegível legado por descritor.
    seed(pendingRow('cleanup_leg', now - 3 * HOUR));
    seed(markerRow('cleanup_resolved_leg', now - 2 * HOUR, { descriptorId: 'cleanup_leg' }));
    // Pending antigo sem marcador: bloqueado, nunca candidato.
    seed(pendingRow('cleanup_blocked', now - 5 * HOUR));
    // Terminal recente: ainda não elegível.
    seed(pendingRow('cleanup_recent', now - 10 * 60 * 1000));
    seed(
      markerRow('cleanup_resolved_batch_recent', now - 5 * 60 * 1000, {
        descriptorIds: ['cleanup_recent'],
      }),
    );
    // Agregado segurando descritor vencido atrás de outro não vencido:
    // expurgar um lado só quebraria a lineage, então nenhum dos dois entra.
    seed(pendingRow('cleanup_held', now - 3 * HOUR));
    seed(
      pendingRow('cleanup_future', now - 3 * HOUR, {
        recoveryExpiresAt: new Date(now + HOUR).toISOString(),
      }),
    );
    seed(
      markerRow('cleanup_resolved_batch_held', now - 2 * HOUR, {
        descriptorIds: ['cleanup_held', 'cleanup_future'],
      }),
    );
    // Marcador órfão (descritor ausente) e marcador ilegível: lineage quebrada.
    seed(
      markerRow(
        'cleanup_expired_batch_orphan',
        now - 2 * HOUR,
        {
          descriptorIds: ['cleanup_missing'],
        },
        'AUTOMATION_CLEANUP_EXPIRED',
      ),
    );
    seed(markerRow('cleanup_resolved_batch_broken', now - 2 * HOUR, 'not-json'));

    const inventory = await inventoryAutomationCleanupPurgeCandidates('org-1', now);
    expect(inventory.eligibleDescriptorIds).toEqual(['cleanup_agg', 'cleanup_leg']);
    expect(inventory.eligibleMarkerIds).toEqual([
      'cleanup_resolved_batch_agg',
      'cleanup_resolved_leg',
    ]);
    expect(inventory.blockedPending).toBe(1);
    expect(inventory.notYetEligible).toBe(3);
    expect(inventory.unresolvedMarkerIds).toEqual(['cleanup_expired_batch_orphan']);
    expect(inventory.unreadableMarkers).toBe(1);
    expect(inventory.truncated).toBe(false);
    expect(inventory.oldestEligibleAt).toEqual(expect.any(String));
    // Inventário é somente-leitura: nada apagado nem gravado.
    expect(mocks.auditRows.size).toBe(12);
  });

  it('varredura reporta candidatos a expurgo com throttle por tenant, sem apagar', async () => {
    const now = Date.now();
    seed(pendingRow('cleanup_agg', now - 3 * HOUR));
    seed(
      markerRow('cleanup_resolved_batch_agg', now - 2 * HOUR, {
        descriptorIds: ['cleanup_agg'],
        retentionClass: 'automation-cleanup-ephemeral',
        retentionEligibleAfter: new Date(now - 2 * HOUR).toISOString(),
      }),
    );

    // Linha bloqueada/órfã/ilegível também precisa virar métrica: sem série,
    // Ayla/Íon só veem log condicional e nenhum alerta dispara. Pending
    // recente ilegível: recuperação não resolve e expirados não alcança.
    seed({
      ...pendingRow('cleanup_blocked', now - 10 * 60 * 1000),
      details: 'not-json',
    });
    seed(
      markerRow(
        'cleanup_expired_batch_orphan',
        now - 2 * HOUR,
        { descriptorIds: ['cleanup_missing'] },
        'AUTOMATION_CLEANUP_EXPIRED',
      ),
    );
    seed(markerRow('cleanup_resolved_batch_broken', now - 2 * HOUR, 'not-json'));

    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({
      purgeCandidates: 2,
    });
    const rows = await automationCleanupPurgeInventoryRows.get();
    const value = (kind: string) =>
      rows.values.find((v) => v.labels.tenant === 'org-1' && v.labels.kind === kind)?.value;
    expect(value('eligible_descriptor')).toBe(1);
    expect(value('eligible_marker')).toBe(1);
    expect(value('blocked_pending')).toBe(1);
    expect(value('unresolved_marker')).toBe(1);
    expect(value('unreadable_marker')).toBe(1);
    expect(value('truncated')).toBe(0);
    const age = await automationCleanupPurgeInventoryAgeSeconds.get();
    expect(age.values.find((v) => v.labels.tenant === 'org-1')?.value).toBeGreaterThanOrEqual(3000);
    // Carimbo do inventário: é o que permite à regra de alerta ignorar o
    // retrato velho de réplica sem a trava (frescor por instância).
    const stamp = await automationCleanupPurgeInventoryLastTimestampSeconds.get();
    expect(stamp.values.find((v) => v.labels.tenant === 'org-1')?.value).toBe(
      Math.floor(now / 1000),
    );
    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({
      purgeCandidates: 0,
    });
    expect(mocks.auditRows.size).toBe(5);
  });

  it('tenant que some da descoberta perde a série: alerta não dispara para tenant morto', async () => {
    const now = Date.now();
    seed(pendingRow('cleanup_agg', now - 3 * HOUR));
    seed(
      markerRow('cleanup_resolved_batch_agg', now - 2 * HOUR, {
        descriptorIds: ['cleanup_agg'],
        retentionClass: 'automation-cleanup-ephemeral',
        retentionEligibleAfter: new Date(now - 2 * HOUR).toISOString(),
      }),
    );
    await runAutomationCleanupRecoverySweep(now);
    const tenantValues = async (tenant: string) => {
      const rows = await automationCleanupPurgeInventoryRows.get();
      const age = await automationCleanupPurgeInventoryAgeSeconds.get();
      const stamp = await automationCleanupPurgeInventoryLastTimestampSeconds.get();
      return {
        rows: rows.values.filter((v) => v.labels.tenant === tenant),
        age: age.values.filter((v) => v.labels.tenant === tenant),
        stamp: stamp.values.filter((v) => v.labels.tenant === tenant),
      };
    };
    expect((await tenantValues('org-1')).rows.length).toBeGreaterThan(0);
    expect((await tenantValues('org-1')).age).toHaveLength(1);

    // Tenant morto (fora da descoberta): a série positiva não pode ficar
    // congelada até restart, senão a regra de alerta (for: 2h) dispara
    // para sempre. Tenant vivo mantém a série mesmo com inventário throttled.
    mocks.organizations = ['org-2'];
    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({
      prunedTenants: 1,
    });
    expect(await tenantValues('org-1')).toEqual({ rows: [], age: [], stamp: [] });
    expect((await tenantValues('org-2')).rows.length).toBeGreaterThan(0);
    // Tombstone da poda legítima: é o sinal na fonte que distingue este
    // sumiço (descoberta confirmou tenant morto) de série que some com
    // outros tenants vivos sem poda — a regra por tenant exclui quem tem
    // tombstone >= último carimbo.
    const pruned = await automationCleanupPurgeInventoryPrunedTimestampSeconds.get();
    expect(pruned.values.find((v) => v.labels.tenant === 'org-1')?.value).toBe(
      Math.floor(now / 1000),
    );
    expect(pruned.values.find((v) => v.labels.tenant === 'org-2')).toBeUndefined();

    // Tenant que volta à descoberta volta a publicar no próximo inventário
    // e o tombstone sai (carimbo novo > poda antiga; sumiço posterior
    // volta a ser detectável).
    mocks.organizations = ['org-1', 'org-2'];
    await runAutomationCleanupRecoverySweep(now + 2 * HOUR);
    expect(
      (await tenantValues('org-1')).rows.find((v) => v.labels.kind === 'eligible_descriptor')
        ?.value,
    ).toBe(1);
    const prunedAfterReturn = await automationCleanupPurgeInventoryPrunedTimestampSeconds.get();
    expect(prunedAfterReturn.values.find((v) => v.labels.tenant === 'org-1')).toBeUndefined();
  });

  it('identidade do processo existe sem inventário: restart sem carimbo entra na guarda', async () => {
    // A guarda de restart da regra por tenant escopa o uptime às
    // instâncias desta aplicação pela série de identidade, publicada na
    // importação do módulo de métricas — réplica que restartou e ainda
    // não inventariou (descoberta falhando) não publica carimbo, mas
    // precisa contar no menor uptime para poda pré-restart com
    // tombstone perdido não alertar como tenant sumido.
    const info = await automationCleanupProcessInfo.get();
    expect(info.values).toEqual([{ labels: {}, value: 1 }]);
  });

  it('identidade, uptime e inventário por tenant saem pelo meter OTEL casados por service_instance_id', async () => {
    // O alvo do otel-collector (:9464) não enxerga série prom-client:
    // sem identidade+uptime no meter OTEL, processo que só exporta via
    // OTLP fica fora da guarda de restart, e job/instance do collector
    // são iguais para toda réplica. Registro pós-provider (instrumento
    // criado antes do MeterProvider global não liga no api 1.10),
    // idempotente, com o mesmo service_instance_id nos dois gauges.
    const now = Date.now();
    seed(pendingRow('cleanup_agg', now - 3 * HOUR));
    seed(
      markerRow('cleanup_resolved_batch_agg', now - 2 * HOUR, {
        descriptorIds: ['cleanup_agg'],
        retentionClass: 'automation-cleanup-ephemeral',
        retentionEligibleAfter: new Date(now - 2 * HOUR).toISOString(),
      }),
    );
    // Inventário registrado ANTES do provider/registro OTEL: o callback
    // precisa enxergar o estado já publicado no prom-client, senão o
    // collector fica cego até o próximo inventário (throttle de 1h).
    await runAutomationCleanupRecoverySweep(now);
    const { metrics } = await import('@opentelemetry/api');
    const {
      AggregationTemporality,
      InMemoryMetricExporter,
      MeterProvider,
      PeriodicExportingMetricReader,
    } = await import('@opentelemetry/sdk-metrics');
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
    });
    metrics.setGlobalMeterProvider(provider);
    try {
      registerAutomationCleanupOtelMetrics();
      registerAutomationCleanupOtelMetrics();
      await provider.forceFlush();
      const exported = exporter
        .getMetrics()
        .flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics));
      const identity = exported.find(
        (m) => m.descriptor.name === 'automation_cleanup_process_info',
      );
      const uptime = exported.find(
        (m) => m.descriptor.name === 'automation_cleanup_process_uptime_seconds',
      );
      expect(identity?.dataPoints).toHaveLength(1);
      expect(identity?.dataPoints[0]?.value).toBe(1);
      expect(uptime?.dataPoints).toHaveLength(1);
      expect(uptime?.dataPoints[0]?.value).toBeGreaterThan(0);
      const instanceId = identity?.dataPoints[0]?.attributes.service_instance_id;
      expect(instanceId).toBeTruthy();
      expect(uptime?.dataPoints[0]?.attributes.service_instance_id).toBe(instanceId);
      // Inventário inteiro no mesmo meter: sem rows/age/carimbo/tombstone
      // via OTLP, Prometheus que scrapeia só o collector enxerga a
      // instância mas nenhuma regra por tenant dispara.
      const points = (name: string) =>
        exported.find((m) => m.descriptor.name === name)?.dataPoints ?? [];
      const rows = points('automation_cleanup_purge_inventory_rows').filter(
        (point) => point.attributes.tenant === 'org-1',
      );
      expect(rows).toHaveLength(9);
      expect(rows.find((point) => point.attributes.kind === 'eligible_descriptor')?.value).toBe(1);
      expect(rows.every((point) => point.attributes.service_instance_id === instanceId)).toBe(true);
      const age = points('automation_cleanup_purge_oldest_eligible_age_seconds').find(
        (point) => point.attributes.tenant === 'org-1',
      );
      expect(age?.value).toBeGreaterThanOrEqual(3000);
      expect(age?.attributes.service_instance_id).toBe(instanceId);
      const stamp = points('automation_cleanup_purge_inventory_last_timestamp_seconds').find(
        (point) => point.attributes.tenant === 'org-1',
      );
      expect(stamp?.value).toBe(Math.floor(now / 1000));
      expect(stamp?.attributes.service_instance_id).toBe(instanceId);

      // Poda confirmada: rows/age/carimbo viram NaN no export seguinte
      // e o tombstone atravessa o OTLP — o SDK cumulative retém
      // datapoint não observado, então só parar de observar congelaria
      // o retrato positivo no collector e dispararia para tenant
      // morto; NaN faz as comparações das regras falsas. Sem
      // tombstone, a regra por tenant trataria poda legítima como
      // sumiço.
      mocks.organizations = ['org-2'];
      await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({
        prunedTenants: 1,
      });
      await provider.forceFlush();
      const latest = exporter.getMetrics().at(-1);
      const latestMetrics = latest?.scopeMetrics.flatMap((scope) => scope.metrics) ?? [];
      const latestPoints = (name: string) =>
        latestMetrics.find((m) => m.descriptor.name === name)?.dataPoints ?? [];
      for (const name of [
        'automation_cleanup_purge_inventory_rows',
        'automation_cleanup_purge_oldest_eligible_age_seconds',
        'automation_cleanup_purge_inventory_last_timestamp_seconds',
      ]) {
        const prunedPoints = latestPoints(name).filter(
          (point) => point.attributes.tenant === 'org-1',
        );
        expect(prunedPoints.length, name).toBeGreaterThan(0);
        expect(
          prunedPoints.every((point) => Number.isNaN(point.value)),
          name,
        ).toBe(true);
      }
      const tombstone = latestPoints(
        'automation_cleanup_purge_inventory_pruned_timestamp_seconds',
      ).find((point) => point.attributes.tenant === 'org-1');
      expect(tombstone?.value).toBe(Math.floor(now / 1000));
      expect(tombstone?.attributes.service_instance_id).toBe(instanceId);
    } finally {
      await provider.shutdown();
      metrics.disable();
    }
  });

  it('view de cardinalidade alinha rows aos gauges por tenant e overflow é datapoint próprio', async () => {
    // Default do SDK: 2.000 datapoints por instrumento. `rows` emite
    // 9 kinds por tenant => colapsava a partir de ~222 tenants num
    // datapoint `otel.metric.overflow=true` sem tenant, enquanto
    // age/carimbo (1/tenant) seguiam até 2.000 — tenant além do
    // limite sumia das regras de conteúdo sem sinal. A view escopada
    // ao meter do cleanup dá a `rows` 9x a capacidade de tenants dos
    // demais gauges; estourada a capacidade, o overflow continua
    // existindo como datapoint próprio (é ele que a regra
    // AutomationCleanupOtelCardinalityOverflow enxerga), sem derrubar
    // os tenants dentro do limite.
    vi.resetModules();
    const fresh = await import('../automation-cleanup-metrics.js');
    const now = Date.now();
    for (const organizationId of ['org-a', 'org-b', 'org-c']) {
      fresh.recordAutomationCleanupPurgeInventory(
        {
          organizationId,
          scannedDescriptors: 1,
          scannedMarkers: 0,
          truncated: false,
          eligibleDescriptorIds: [],
          eligibleMarkerIds: [],
          blockedPending: 0,
          notYetEligible: 0,
          unresolvedMarkerIds: [],
          unreadableMarkers: 0,
          oldestEligibleAt: null,
        },
        now,
      );
    }
    const { metrics } = await import('@opentelemetry/api');
    const {
      AggregationTemporality,
      InMemoryMetricExporter,
      MeterProvider,
      PeriodicExportingMetricReader,
    } = await import('@opentelemetry/sdk-metrics');
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
      // Capacidade de 2 tenants: rows = 18 datapoints + vaga do
      // overflow, demais = 2 + vaga do overflow.
      views: fresh.automationCleanupOtelViews(2),
    });
    metrics.setGlobalMeterProvider(provider);
    try {
      fresh.registerAutomationCleanupOtelMetrics();
      await provider.forceFlush();
      const exported = exporter
        .getMetrics()
        .flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics));
      const points = (name: string) =>
        exported.find((m) => m.descriptor.name === name)?.dataPoints ?? [];
      const rows = points('automation_cleanup_purge_inventory_rows');
      const rowsOverflow = rows.filter(
        (point) => point.attributes['otel.metric.overflow'] === true,
      );
      expect(rowsOverflow).toHaveLength(1);
      expect(rowsOverflow[0]?.attributes.tenant).toBeUndefined();
      // Dentro do limite: 2 tenants x 9 kinds completos.
      expect(rows.filter((point) => point.attributes.tenant)).toHaveLength(18);
      const stamps = points('automation_cleanup_purge_inventory_last_timestamp_seconds');
      expect(
        stamps.filter((point) => point.attributes['otel.metric.overflow'] === true),
      ).toHaveLength(1);
      expect(stamps.filter((point) => point.attributes.tenant)).toHaveLength(2);
    } finally {
      await provider.shutdown();
      metrics.disable();
      vi.resetModules();
    }
  });

  it('tenant podado antes da primeira coleta OTEL não ocupa vaga nem gera overflow', async () => {
    // Inventário registrado e podado antes do provider/primeira coleta:
    // nenhum datapoint positivo desse tenant existe no SDK, então NaN e
    // tombstone OTEL não têm retrato para apagar nem sumiço para
    // excluir. Observá-los mesmo assim aloca datapoints cumulative que
    // nunca serão evictados neste processo e pode empurrar tenant vivo
    // para o overflow. Com capacidade para 2 tenants, os 2 vivos têm de
    // sair completos e sem datapoint de overflow.
    vi.resetModules();
    const fresh = await import('../automation-cleanup-metrics.js');
    const now = Date.now();
    const inventory = (organizationId: string) => ({
      organizationId,
      scannedDescriptors: 1,
      scannedMarkers: 0,
      truncated: false,
      eligibleDescriptorIds: [],
      eligibleMarkerIds: [],
      blockedPending: 0,
      notYetEligible: 0,
      unresolvedMarkerIds: [],
      unreadableMarkers: 0,
      oldestEligibleAt: null,
    });
    fresh.recordAutomationCleanupPurgeInventory(inventory('org-podado-antes'), now);
    expect(fresh.pruneAutomationCleanupPurgeInventoryTenants([], now)).toBe(1);
    fresh.recordAutomationCleanupPurgeInventory(inventory('org-a'), now);
    fresh.recordAutomationCleanupPurgeInventory(inventory('org-b'), now);

    const { metrics } = await import('@opentelemetry/api');
    const {
      AggregationTemporality,
      InMemoryMetricExporter,
      MeterProvider,
      PeriodicExportingMetricReader,
    } = await import('@opentelemetry/sdk-metrics');
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
      views: fresh.automationCleanupOtelViews(2),
    });
    metrics.setGlobalMeterProvider(provider);
    try {
      fresh.registerAutomationCleanupOtelMetrics();
      await provider.forceFlush();
      const exported = exporter
        .getMetrics()
        .flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics));
      const points = (name: string) =>
        exported.find((m) => m.descriptor.name === name)?.dataPoints ?? [];
      for (const name of [
        'automation_cleanup_purge_inventory_rows',
        'automation_cleanup_purge_oldest_eligible_age_seconds',
        'automation_cleanup_purge_inventory_last_timestamp_seconds',
        'automation_cleanup_purge_inventory_pruned_timestamp_seconds',
      ]) {
        expect(
          points(name).filter((point) => point.attributes['otel.metric.overflow'] === true),
          name,
        ).toHaveLength(0);
        expect(
          points(name).filter((point) => point.attributes.tenant === 'org-podado-antes'),
          name,
        ).toHaveLength(0);
      }
      expect(
        points('automation_cleanup_purge_inventory_rows').filter(
          (point) => point.attributes.tenant,
        ),
      ).toHaveLength(18);
      expect(
        points('automation_cleanup_purge_inventory_last_timestamp_seconds').filter(
          (point) => point.attributes.tenant,
        ),
      ).toHaveLength(2);
    } finally {
      await provider.shutdown();
      metrics.disable();
      vi.resetModules();
    }
  });

  it('tenant coletado que volta e é podado antes da coleta mantém NaN e tombstone OTEL', async () => {
    // O datapoint positivo de quem já foi coletado fica retido no SDK
    // cumulative (sem evicção neste processo): se o tenant é podado,
    // volta a inventariar e é podado de novo antes da coleta seguinte,
    // NaN/tombstone precisam sair mesmo assim — senão o retrato
    // positivo congelado volta a contar nas regras e a poda legítima
    // vira sumiço sem tombstone. A flag de "já coletado" não pode ser
    // apagada na primeira poda.
    vi.resetModules();
    const fresh = await import('../automation-cleanup-metrics.js');
    const now = Date.now();
    const inventory = (organizationId: string) => ({
      organizationId,
      scannedDescriptors: 1,
      scannedMarkers: 0,
      truncated: false,
      eligibleDescriptorIds: ['descriptor-1'],
      eligibleMarkerIds: [],
      blockedPending: 0,
      notYetEligible: 0,
      unresolvedMarkerIds: [],
      unreadableMarkers: 0,
      oldestEligibleAt: new Date(now - HOUR).toISOString(),
    });
    fresh.recordAutomationCleanupPurgeInventory(inventory('org-a'), now);
    fresh.recordAutomationCleanupPurgeInventory(inventory('org-b'), now);

    const { metrics } = await import('@opentelemetry/api');
    const {
      AggregationTemporality,
      InMemoryMetricExporter,
      MeterProvider,
      PeriodicExportingMetricReader,
    } = await import('@opentelemetry/sdk-metrics');
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
      views: fresh.automationCleanupOtelViews(2),
    });
    metrics.setGlobalMeterProvider(provider);
    try {
      fresh.registerAutomationCleanupOtelMetrics();
      await provider.forceFlush();
      // Poda, retorno e nova poda sem coleta no meio.
      expect(fresh.pruneAutomationCleanupPurgeInventoryTenants(['org-a'], now)).toBe(1);
      fresh.recordAutomationCleanupPurgeInventory(inventory('org-b'), now);
      expect(fresh.pruneAutomationCleanupPurgeInventoryTenants(['org-a'], now)).toBe(1);
      await provider.forceFlush();
      const latest = exporter.getMetrics().at(-1);
      const latestMetrics = latest?.scopeMetrics.flatMap((scope) => scope.metrics) ?? [];
      const points = (name: string) =>
        latestMetrics.find((m) => m.descriptor.name === name)?.dataPoints ?? [];
      for (const name of [
        'automation_cleanup_purge_inventory_rows',
        'automation_cleanup_purge_oldest_eligible_age_seconds',
        'automation_cleanup_purge_inventory_last_timestamp_seconds',
      ]) {
        const prunedPoints = points(name).filter((point) => point.attributes.tenant === 'org-b');
        expect(prunedPoints.length, name).toBeGreaterThan(0);
        expect(
          prunedPoints.every((point) => Number.isNaN(point.value)),
          name,
        ).toBe(true);
        expect(
          points(name).filter((point) => point.attributes['otel.metric.overflow'] === true),
          name,
        ).toHaveLength(0);
      }
      const tombstone = points('automation_cleanup_purge_inventory_pruned_timestamp_seconds').find(
        (point) => point.attributes.tenant === 'org-b',
      );
      expect(tombstone?.value).toBe(Math.floor(now / 1000));
    } finally {
      await provider.shutdown();
      metrics.disable();
      vi.resetModules();
    }
  });

  it('tombstone expira depois da janela da regra: cardinalidade não cresce sem bound', async () => {
    const now = Date.now();
    await runAutomationCleanupRecoverySweep(now);
    mocks.organizations = ['org-2'];
    await expect(runAutomationCleanupRecoverySweep(now)).resolves.toMatchObject({
      prunedTenants: 1,
    });
    const pruned = await automationCleanupPurgeInventoryPrunedTimestampSeconds.get();
    expect(pruned.values.find((v) => v.labels.tenant === 'org-1')).toBeDefined();

    // A regra por tenant só enxerga o último carimbo por 3h
    // (`last_over_time[3h]`) e o Prometheus retém a última amostra do
    // tombstone por mais 3h depois da remoção: expirar na fonte após 3h
    // mantém a exclusão cobrindo todo o caminho e limita a cardinalidade
    // aos tenants podados na janela, em vez de uma série por tenant morto
    // para sempre neste processo.
    await runAutomationCleanupRecoverySweep(now + 3 * HOUR + 60_000);
    const expired = await automationCleanupPurgeInventoryPrunedTimestampSeconds.get();
    expect(expired.values.find((v) => v.labels.tenant === 'org-1')).toBeUndefined();
  });
});

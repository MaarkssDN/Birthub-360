import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const redisStore = new Map<string, string>();
  const parseShared = (raw: string | undefined) => {
    const [count, expiresAt] = (raw ?? '').split(':').map(Number);
    return {
      count: Number.isFinite(count) ? count : 0,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
    };
  };
  return {
    prisma: {
      auditLog: {
        create: vi.fn(),
        updateMany: vi.fn(),
        deleteMany: vi.fn(),
        findMany: vi.fn(),
      },
      report: { deleteMany: vi.fn() },
      assistantMessage: { deleteMany: vi.fn() },
    },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    lock: {
      acquire: vi.fn(),
      renew: vi.fn(),
      release: vi.fn(),
    },
    redis: {
      store: redisStore,
      eval: vi.fn(async (_script: string, _numKeys: number, key: string, ...args: unknown[]) => {
        const [mode, first, second, third] = args;
        const current = parseShared(redisStore.get(key));
        if (mode === 'touch') {
          const now = Number(first);
          const extendMs = Number(second);
          if (current.count <= 0 || current.expiresAt <= now) return 0;
          const expiresAt = Math.max(current.expiresAt, now + extendMs);
          redisStore.set(key, `${current.count}:${expiresAt}`);
          return current.count;
        }
        const floor = Number(first);
        const now = Number(second);
        const backlog = Number(third) === 1;
        const previous = current.expiresAt > now ? current.count : 0;
        const next = Math.min(10, Math.max(previous + 1, floor));
        const waitMs = backlog ? Math.min(60_000, 5_000 * 2 ** (next - 1)) : 60_000;
        redisStore.set(key, `${next}:${now + waitMs + 60_000}`);
        return next;
      }),
      del: vi.fn(async (key: string) => (redisStore.delete(key) ? 1 : 0)),
      zadd: vi.fn(async () => 1),
      zrangebyscore: vi.fn(async () => [] as string[]),
      set: vi.fn(async () => 'OK' as string | null),
    },
  };
});

vi.mock('../../../../lib/prisma.js', () => ({ prisma: m.prisma }));
vi.mock('../../../../lib/logger.js', () => ({ logger: m.logger }));
vi.mock('../../../../lib/queue/distributedLock.js', () => ({
  acquireDistributedLock: m.lock.acquire,
}));
vi.mock('../../../../lib/queue/redis.js', () => ({
  cacheConnection: {
    eval: m.redis.eval,
    del: m.redis.del,
    zadd: m.redis.zadd,
    zrangebyscore: m.redis.zrangebyscore,
    set: m.redis.set,
  },
  redisConfigured: true,
}));

const {
  __resetCompensationRecoveryThrottleForTests,
  COMPENSATION_GRACE_MS,
  COMPENSATION_QUARANTINE_RETENTION_MS,
  claimCompensationIntentFullSweep,
  claimDueCompensationIntentOrganizations,
  compensateIntentNow,
  confirmCompensationIntent,
  createCompensationIntent,
  forgetCompensationIntentOrganization,
  recoverExpiredCompensationIntents,
  registerCompensationIntentOrganization,
} = await import('../compensation-intent.service.js');

const ORG = 'org-a';

beforeEach(() => {
  vi.clearAllMocks();
  m.redis.store.clear();
  __resetCompensationRecoveryThrottleForTests();
  m.prisma.auditLog.create.mockResolvedValue({ id: 'intent-1' });
  m.prisma.auditLog.updateMany.mockImplementation(async ({ where }: any) => ({
    count: where.id?.in?.length ?? 1,
  }));
  m.prisma.auditLog.deleteMany.mockImplementation(async ({ where }: any) => ({
    count: where.id?.in?.length ?? 1,
  }));
  m.prisma.auditLog.findMany.mockResolvedValue([]);
  m.prisma.report.deleteMany.mockResolvedValue({ count: 1 });
  m.prisma.assistantMessage.deleteMany.mockResolvedValue({ count: 2 });
  m.lock.renew.mockResolvedValue(true);
  m.lock.release.mockResolvedValue(undefined);
  m.lock.acquire.mockImplementation(async () => ({
    runId: 'lock-1',
    acquired: true,
    reason: 'acquired',
    renew: m.lock.renew,
    release: m.lock.release,
  }));
});

describe('createCompensationIntent', () => {
  it('grava intent PENDING tenant-scoped só com kind+ids (sem conteúdo)', async () => {
    const intent = await createCompensationIntent({
      organizationId: ORG,
      kind: 'report',
      targetIds: ['rep-1'],
    });
    expect(intent.id).toBe('intent-1');
    const data = m.prisma.auditLog.create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      action: 'PENDING',
      entity: 'AiCompensationIntent',
      entityId: 'rep-1',
      tenantId: ORG,
    });
    expect(JSON.parse(data.details)).toEqual({ v: 1, kind: 'report', targetIds: ['rep-1'] });
  });
});

describe('confirmCompensationIntent', () => {
  it('remove o marcador na hora (sem acumular CONFIRMED p/ varredura)', async () => {
    await confirmCompensationIntent({
      id: 'intent-1',
      organizationId: ORG,
      kind: 'report',
      targetIds: ['rep-1'],
    });
    expect(m.prisma.auditLog.deleteMany).toHaveBeenCalledWith({
      where: { id: 'intent-1', tenantId: ORG, entity: 'AiCompensationIntent', action: 'PENDING' },
    });
    expect(m.prisma.auditLog.updateMany).not.toHaveBeenCalled();
  });

  it('falha definitiva após retries lança (sem sucesso falso)', async () => {
    m.prisma.auditLog.deleteMany.mockRejectedValue(new Error('db down'));
    await expect(
      confirmCompensationIntent({
        id: 'intent-1',
        organizationId: ORG,
        kind: 'report',
        targetIds: ['rep-1'],
      }),
    ).rejects.toThrow('db down');
    expect(m.prisma.auditLog.deleteMany).toHaveBeenCalledTimes(3);
  });
});

describe('compensateIntentNow', () => {
  it('deleta alvo tenant-scoped e só então remove o intent', async () => {
    await compensateIntentNow({
      id: 'intent-1',
      organizationId: ORG,
      kind: 'report',
      targetIds: ['rep-1'],
    });
    expect(m.prisma.report.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rep-1'] }, organizationId: ORG },
    });
    expect(m.prisma.auditLog.deleteMany).toHaveBeenCalled();
  });

  it('delete do alvo falhando mantém intent PENDING para recuperação', async () => {
    m.prisma.report.deleteMany.mockRejectedValue(new Error('db down'));
    await expect(
      compensateIntentNow({
        id: 'intent-1',
        organizationId: ORG,
        kind: 'report',
        targetIds: ['rep-1'],
      }),
    ).rejects.toThrow('db down');
    expect(m.prisma.auditLog.deleteMany).not.toHaveBeenCalled();
  });

  it('assistant-turn deleta tenant+usuário-scoped; sem actorId não deleta às cegas', async () => {
    await compensateIntentNow({
      id: 'intent-2',
      organizationId: ORG,
      actorId: 'u1',
      kind: 'assistant-turn',
      targetIds: ['m1', 'm2'],
    });
    expect(m.prisma.assistantMessage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'm2'] }, organizationId: ORG, userId: 'u1' },
    });
    await expect(
      compensateIntentNow({
        id: 'intent-3',
        organizationId: ORG,
        kind: 'assistant-turn',
        targetIds: ['m1'],
      }),
    ).rejects.toThrow('sem actorId');
  });
});

describe('recoverExpiredCompensationIntents (processo morto)', () => {
  it('PENDING vencido: deleta órfão e marcador; CONFIRMED vencido: só marcador', async () => {
    m.prisma.auditLog.findMany
      .mockResolvedValueOnce([
        {
          id: 'intent-orphan',
          actorId: null,
          details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
        },
      ])
      .mockResolvedValueOnce([{ id: 'intent-ok' }]);
    const now = Date.now();
    const recovered = await recoverExpiredCompensationIntents(ORG, { now, force: true });
    expect(recovered).toMatchObject({
      recoveredOrphans: 1,
      confirmedCleaned: 1,
      quarantined: 0,
      throttled: false,
    });
    // Só o órfão é deletado; o relatório confirmado jamais é tocado.
    expect(m.prisma.report.deleteMany).toHaveBeenCalledTimes(1);
    expect(m.prisma.report.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rep-orphan'] }, organizationId: ORG },
    });
    const where = m.prisma.auditLog.findMany.mock.calls[0]?.[0].where;
    expect(where.tenantId).toBe(ORG);
    expect(where.action).toBe('PENDING');
    expect(where.timestamp.lt.getTime()).toBe(now - COMPENSATION_GRACE_MS);
    // CONFIRMED legado sai em bulk com orçamento próprio, sem tocar alvo.
    const confirmedQuery = m.prisma.auditLog.findMany.mock.calls[1]?.[0];
    expect(confirmedQuery.where.action).toBe('CONFIRMED');
    expect(confirmedQuery.take).toBe(500);
    expect(m.prisma.auditLog.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['intent-ok'] },
        tenantId: ORG,
        entity: 'AiCompensationIntent',
        action: 'CONFIRMED',
      },
    });
  });

  it('intent ilegível vai p/ quarentena (não deleta às cegas) e não trava os demais', async () => {
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      { id: 'intent-bad', actorId: null, details: 'não-json' },
      {
        id: 'intent-good',
        actorId: 'u1',
        details: JSON.stringify({ v: 1, kind: 'assistant-turn', targetIds: ['m1', 'm2'] }),
      },
    ]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 1, confirmedCleaned: 0, quarantined: 1 });
    expect(m.prisma.assistantMessage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'm2'] }, organizationId: ORG, userId: 'u1' },
    });
    expect(m.logger.warn).toHaveBeenCalled();
    expect(m.prisma.auditLog.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['intent-bad'] },
        tenantId: ORG,
        entity: 'AiCompensationIntent',
        action: 'PENDING',
      },
      data: { action: 'QUARANTINED' },
    });
  });

  it('cabeça ilegível não bloqueia: pagina além dos 20 e recupera o válido', async () => {
    const bad = Array.from({ length: 20 }, (_, i) => ({
      id: `intent-bad-${i}`,
      actorId: null,
      details: 'não-json',
    }));
    m.prisma.auditLog.findMany.mockResolvedValueOnce(bad).mockResolvedValueOnce([
      {
        id: 'intent-good',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-good'] }),
      },
    ]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 1, quarantined: 20, pendingScanned: 21 });
    expect(m.prisma.report.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rep-good'] }, organizationId: ORG },
    });
    // Segunda página exclui os ids já vistos (sem cursor sobre linha removida).
    const secondWhere = m.prisma.auditLog.findMany.mock.calls[1]?.[0].where;
    expect(secondWhere.id.notIn).toHaveLength(20);
  });

  it('assistant-turn sem actorId é quarentenado, sem deletar às cegas', async () => {
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-noactor',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'assistant-turn', targetIds: ['m1'] }),
      },
    ]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 0, quarantined: 1 });
    expect(m.prisma.assistantMessage.deleteMany).not.toHaveBeenCalled();
    expect(m.prisma.auditLog.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { action: 'QUARANTINED' } }),
    );
  });

  it('expurga quarentena vencida pela retenção (30d da criação)', async () => {
    const now = Date.now();
    const recovered = await recoverExpiredCompensationIntents(ORG, { now, force: true });
    expect(recovered.quarantinePurged).toBe(1);
    expect(m.prisma.auditLog.deleteMany).toHaveBeenCalledWith({
      where: {
        tenantId: ORG,
        entity: 'AiCompensationIntent',
        action: 'QUARANTINED',
        timestamp: { lt: new Date(now - COMPENSATION_QUARANTINE_RETENTION_MS) },
      },
    });
  });

  it('backlog CONFIRMED não consome orçamento de órfãos: 20 PENDING + 500 CONFIRMED numa varredura', async () => {
    const pending = Array.from({ length: 20 }, (_, i) => ({
      id: `intent-orphan-${i}`,
      actorId: null,
      details: JSON.stringify({ v: 1, kind: 'report', targetIds: [`rep-${i}`] }),
    }));
    const confirmed = Array.from({ length: 500 }, (_, i) => ({ id: `intent-ok-${i}` }));
    m.prisma.auditLog.findMany.mockResolvedValueOnce(pending).mockResolvedValueOnce(confirmed);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({
      recoveredOrphans: 20,
      confirmedCleaned: 500,
      pendingScanned: 20,
      confirmedScanned: 500,
      backlogRemaining: true,
    });
    expect(m.prisma.report.deleteMany).toHaveBeenCalledTimes(20);
    // Marcadores PENDING em lote + CONFIRMED em bulk: 1 query cada.
    const bulkDeletes = m.prisma.auditLog.deleteMany.mock.calls.filter((call: any[]) =>
      Array.isArray(call[0].where.id?.in),
    );
    expect(bulkDeletes).toHaveLength(2);
    expect(bulkDeletes[0][0].where.id.in).toHaveLength(20);
    expect(bulkDeletes[1][0].where.id.in).toHaveLength(500);
  });

  it('falha na limpeza CONFIRMED não bloqueia recuperação de órfão', async () => {
    m.prisma.auditLog.findMany
      .mockResolvedValueOnce([
        {
          id: 'intent-orphan',
          actorId: null,
          details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
        },
      ])
      .mockRejectedValueOnce(new Error('db down'));
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({
      recoveredOrphans: 1,
      confirmedCleaned: 0,
      confirmedScanned: 0,
      failed: true,
    });
    expect(m.prisma.report.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('falha ao remover marcadores em lote não conta recuperado (reprocessa depois)', async () => {
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.auditLog.deleteMany.mockImplementation(async ({ where }: any) => {
      if (where.action === 'PENDING') throw new Error('db down');
      return { count: 1 };
    });
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 0, pendingScanned: 1 });
    // Alvo já deletado (idempotente); marcador segue p/ próxima varredura.
    expect(m.prisma.report.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('backlog restante encurta throttle: próxima leitura segue drenando', async () => {
    const pending = Array.from({ length: 20 }, (_, i) => ({
      id: `intent-orphan-${i}`,
      actorId: null,
      details: JSON.stringify({ v: 1, kind: 'report', targetIds: [`rep-${i}`] }),
    }));
    const t0 = Date.now();
    m.prisma.auditLog.findMany.mockResolvedValueOnce(pending).mockResolvedValueOnce([]);
    await recoverExpiredCompensationIntents(ORG, { now: t0 });
    // 6s depois (throttle cheio seria 60s): varre de novo e esvazia.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(4);
    // Sem backlog, throttle cheio volta: 6s depois não varre.
    await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(4);
  });

  it('throttle por organização evita varredura a cada leitura', async () => {
    await recoverExpiredCompensationIntents(ORG);
    const throttled = await recoverExpiredCompensationIntents(ORG);
    expect(throttled).toMatchObject({
      throttled: true,
      recoveredOrphans: 0,
      pendingScanned: 0,
      confirmedScanned: 0,
      failed: false,
    });
    // 1 varredura = query PENDING + query CONFIRMED; a 2ª é throttled.
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(2);
    await recoverExpiredCompensationIntents('org-b');
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(4);
  });

  it('falha da varredura não lança (leitura que disparou segue)', async () => {
    m.prisma.auditLog.findMany.mockRejectedValue(new Error('db down'));
    await expect(recoverExpiredCompensationIntents(ORG, { force: true })).resolves.toMatchObject({
      recoveredOrphans: 0,
      throttled: false,
    });
  });
});

describe('retorno estruturado (matriz scanned)', () => {
  it('separa pendingScanned de confirmedScanned (sem soma genérica)', async () => {
    m.prisma.auditLog.findMany
      .mockResolvedValueOnce([
        { id: 'intent-bad', actorId: null, details: 'não-json' },
        {
          id: 'intent-orphan',
          actorId: null,
          details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
        },
      ])
      .mockResolvedValueOnce([{ id: 'intent-ok-1' }, { id: 'intent-ok-2' }]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({
      recoveredOrphans: 1,
      quarantined: 1,
      confirmedCleaned: 2,
      pendingScanned: 2,
      confirmedScanned: 2,
      failed: false,
    });
    expect(recovered).not.toHaveProperty('scanned');
  });

  it('linha buscada além do limit não conta como examinada', async () => {
    const pending = Array.from({ length: 3 }, (_, i) => ({
      id: `intent-orphan-${i}`,
      actorId: null,
      details: JSON.stringify({ v: 1, kind: 'report', targetIds: [`rep-${i}`] }),
    }));
    m.prisma.auditLog.findMany.mockResolvedValueOnce(pending);
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true, limit: 1 });
    expect(recovered).toMatchObject({ recoveredOrphans: 1, pendingScanned: 1 });
    expect(m.prisma.report.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('falha inicial distingue de varredura vazia (scanned zerado + failed)', async () => {
    const empty = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(empty).toMatchObject({ pendingScanned: 0, confirmedScanned: 0, failed: false });
    m.prisma.auditLog.findMany.mockRejectedValueOnce(new Error('db down'));
    const failed = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(failed).toMatchObject({
      pendingScanned: 0,
      confirmedScanned: 0,
      failed: true,
      throttled: false,
    });
  });

  it('falha parcial preserva scanned examinado e marca failed', async () => {
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db down'));
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 0, pendingScanned: 1, failed: true });
  });

  it('falha com item restante conhecido marca backlogRemaining (drenar continua)', async () => {
    // Delete do alvo falha: intent segue PENDING conhecido.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db down'));
    const alvo = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(alvo).toMatchObject({ failed: true, backlogRemaining: true });

    // Update de quarentena falha: ilegível segue PENDING conhecido.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      { id: 'intent-bad', actorId: null, details: 'não-json' },
    ]);
    m.prisma.auditLog.updateMany.mockRejectedValueOnce(new Error('db down'));
    const quarentena = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(quarentena).toMatchObject({ failed: true, backlogRemaining: true, quarantined: 0 });

    // Delete de marcadores falha: marcador segue PENDING conhecido.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan-2',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-2'] }),
      },
    ]);
    m.prisma.auditLog.deleteMany.mockImplementation(async ({ where }: any) => {
      if (where.action === 'PENDING') throw new Error('db down');
      return { count: 1 };
    });
    const marcador = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(marcador).toMatchObject({ failed: true, backlogRemaining: true, recoveredOrphans: 0 });

    // Bulk CONFIRMED: linhas examinadas e delete falho = restante conhecido.
    m.prisma.auditLog.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'intent-ok-1' }, { id: 'intent-ok-2' }]);
    m.prisma.auditLog.deleteMany.mockImplementation(async ({ where }: any) => {
      if (where.action === 'CONFIRMED') throw new Error('db down');
      return { count: 1 };
    });
    const bulk = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(bulk).toMatchObject({
      failed: true,
      backlogRemaining: true,
      confirmedScanned: 2,
      confirmedCleaned: 0,
    });
  });

  it('falha desconhecida (findMany) é failed sem backlog e mantém throttle cheio', async () => {
    const t0 = Date.now();
    m.prisma.auditLog.findMany.mockRejectedValueOnce(new Error('db down'));
    const failed = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(failed).toMatchObject({ failed: true, backlogRemaining: false, throttled: false });
    // Backoff de indisponibilidade: 6s depois segue throttled (não martela o DB).
    const throttled = await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(throttled).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(1);
  });

  it('falha com restante encurta throttle igual backlog de teto', async () => {
    const t0 = Date.now();
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db down'));
    const failed = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(failed).toMatchObject({ failed: true, backlogRemaining: true });
    // 6s depois varre de novo (retry do restante), sem esperar 60s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const retry = await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(retry).toMatchObject({ throttled: false, failed: false, backlogRemaining: false });
    // 2 queries por varredura (PENDING + CONFIRMED) × 2 varreduras.
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(4);
  });

  it('falha conhecida repetida sem progresso faz backoff exponencial (DB degradado)', async () => {
    const t0 = Date.now();
    const orphan = [
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ];
    // 1ª falha: retry rápido (transitório pode resolver em 5s).
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const first = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(first).toMatchObject({ failed: true, backlogRemaining: true });
    // 2ª falha seguida sem progresso: backoff dobra (10s), não martela a cada 5s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const second = await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(second).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    const callsAfterSecond = m.prisma.auditLog.findMany.mock.calls.length;
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(tooSoon).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(callsAfterSecond);
    // Passado o backoff (t0+6s+10s), varre; sucesso zera a sequência.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { now: t0 + 17_000 });
    expect(recovered).toMatchObject({ throttled: false, failed: false, backlogRemaining: false });
    // Falha nova pós-sucesso volta ao retry rápido de 5s (sequência zerada).
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const again = await recoverExpiredCompensationIntents(ORG, { now: t0 + 78_000 });
    expect(again).toMatchObject({ failed: true, backlogRemaining: true });
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const retry = await recoverExpiredCompensationIntents(ORG, { now: t0 + 84_000 });
    expect(retry).toMatchObject({ throttled: false, failed: false });
  });

  it('backoff de falha conhecida tem teto de 60s e é por organização', async () => {
    const t0 = Date.now();
    const orphan = [
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ];
    // Falhas seguidas em ORG: esperas 5s, 10s, 20s, 40s, 60s (teto), 60s.
    let now = t0;
    for (const waitMs of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
      m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
      m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
      const failed = await recoverExpiredCompensationIntents(ORG, { now });
      expect(failed).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
      const calls = m.prisma.auditLog.findMany.mock.calls.length;
      const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: now + waitMs - 1_000 });
      expect(tooSoon).toMatchObject({ throttled: true });
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(calls);
      now += waitMs + 1_000;
    }
    // Outra org não herda o backoff: 1ª falha dela retry em 5s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const other = await recoverExpiredCompensationIntents('org-b', { now });
    expect(other).toMatchObject({ failed: true, backlogRemaining: true });
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const otherRetry = await recoverExpiredCompensationIntents('org-b', { now: now + 6_000 });
    expect(otherRetry).toMatchObject({ throttled: false, failed: false });
  });

  it('falha com progresso mantém retry rápido (drenando, não degradado)', async () => {
    const t0 = Date.now();
    const page = [
      {
        id: 'intent-ok',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-ok'] }),
      },
      {
        id: 'intent-bad',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-bad'] }),
      },
    ];
    // Duas varreduras seguidas: uma recupera, outra falha — há progresso,
    // então o retry segue em 5s nas duas (sem backoff).
    for (const offset of [0, 6_000]) {
      m.prisma.auditLog.findMany.mockResolvedValueOnce(page);
      m.prisma.report.deleteMany
        .mockResolvedValueOnce({ count: 1 })
        .mockRejectedValueOnce(new Error('db degradado'));
      const partial = await recoverExpiredCompensationIntents(ORG, { now: t0 + offset });
      expect(partial).toMatchObject({
        failed: true,
        backlogRemaining: true,
        recoveredOrphans: 1,
        throttled: false,
      });
    }
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const retry = await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(retry).toMatchObject({ throttled: false, failed: false });
  });

  it('falha desconhecida conta na sequência; org ociosa esquece o backoff', async () => {
    const t0 = Date.now();
    const orphan = [
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ];
    // Desconhecida: throttle cheio e sequência=1.
    m.prisma.auditLog.findMany.mockRejectedValueOnce(new Error('db down'));
    const unknown = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(unknown).toMatchObject({ failed: true, backlogRemaining: false });
    // Conhecida logo depois: sequência=2 → espera 10s, não 5s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const known = await recoverExpiredCompensationIntents(ORG, { now: t0 + 61_000 });
    expect(known).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 67_000 });
    expect(tooSoon).toMatchObject({ throttled: true });
    // Org ociosa além da janela+throttle: estado podado, falha nova
    // volta ao retry rápido de 5s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const afterIdle = await recoverExpiredCompensationIntents(ORG, { now: t0 + 200_000 });
    expect(afterIdle).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const retry = await recoverExpiredCompensationIntents(ORG, { now: t0 + 206_000 });
    expect(retry).toMatchObject({ throttled: false, failed: false });
  });

  it('varredura lenta: espera do backoff conta do fim, não do início', async () => {
    const t0 = Date.now();
    let clock = t0;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      m.prisma.auditLog.findMany.mockResolvedValueOnce([
        {
          id: 'intent-orphan',
          actorId: null,
          details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
        },
      ]);
      m.prisma.report.deleteMany.mockImplementationOnce(async () => {
        clock += 70_000;
        throw new Error('db degradado');
      });
      const failed = await recoverExpiredCompensationIntents(ORG, { now: t0 });
      expect(failed).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
      // Terminou em t0+70s: retry só em t0+75s, não já liberado pelo início.
      const calls = m.prisma.auditLog.findMany.mock.calls.length;
      const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 71_000 });
      expect(tooSoon).toMatchObject({ throttled: true, failed: false });
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(calls);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('reserva em voo não é assumida pelo relógio: sem duplicada após 60s', async () => {
    const t0 = Date.now();
    let releaseFirst!: (rows: never[]) => void;
    m.prisma.auditLog.findMany.mockImplementationOnce(
      () =>
        new Promise<never[]>((resolve) => {
          releaseFirst = resolve;
        }),
    );
    const firstPromise = recoverExpiredCompensationIntents(ORG, { now: t0 });
    for (let i = 0; i < 20 && m.prisma.auditLog.findMany.mock.calls.length < 1; i++) {
      await Promise.resolve();
    }
    // Passaram 61s com a 1ª ainda em voo neste processo: a 2ª não assume
    // a janela (reserva em voo não expira pelo relógio) nem duplica.
    const second = await recoverExpiredCompensationIntents(ORG, { now: t0 + 61_000 });
    expect(second).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(1);
    releaseFirst([]);
    const first = await firstPromise;
    expect(first).toMatchObject({ failed: false, backlogRemaining: false, throttled: false });
    // Desfecho limpa o dono e vale o throttle de 60s do fim.
    const calls = m.prisma.auditLog.findMany.mock.calls.length;
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 30_000 });
    expect(tooSoon).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(calls);
  });

  it('reserva renova com o progresso: varredura longa ativa não ganha duplicada', async () => {
    const t0 = Date.now();
    let clock = t0;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      // Página cheia de ilegíveis (quarentena): loop segue p/ próxima página
      // depois de 70s de relógio — além da reserva inicial de 60s.
      const illegible = Array.from({ length: 20 }, (_, i) => ({
        id: `intent-bad-${i}`,
        actorId: null,
        details: 'não-json',
      }));
      m.prisma.auditLog.findMany.mockResolvedValueOnce(illegible);
      m.prisma.auditLog.updateMany.mockImplementationOnce(async ({ where }: any) => {
        clock += 70_000;
        return { count: where.id?.in?.length ?? 1 };
      });
      let releaseSecondPage!: (rows: never[]) => void;
      m.prisma.auditLog.findMany.mockImplementationOnce(
        () =>
          new Promise<never[]>((resolve) => {
            releaseSecondPage = resolve;
          }),
      );
      const firstPromise = recoverExpiredCompensationIntents(ORG, { now: t0 });
      // Espera a 1ª varredura chegar na 2ª página (findMany pendente).
      for (let i = 0; i < 20 && m.prisma.auditLog.findMany.mock.calls.length < 2; i++) {
        await Promise.resolve();
      }
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(2);
      // Em t0+100s a reserva inicial já venceu, mas a varredura progrediu
      // em t0+70s: chamada concorrente é throttled, sem duplicar.
      const concurrent = await recoverExpiredCompensationIntents(ORG, { now: t0 + 100_000 });
      expect(concurrent).toMatchObject({ throttled: true, failed: false });
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(2);
      releaseSecondPage([]);
      const first = await firstPromise;
      expect(first).toMatchObject({ quarantined: 20, throttled: false, failed: false });
    } finally {
      dateNow.mockRestore();
    }
  });

  it('query única travada além da reserva não ganha duplicada (heartbeat)', async () => {
    vi.useFakeTimers();
    try {
      const t0 = Date.now();
      vi.setSystemTime(t0);
      let releaseFirst!: (rows: never[]) => void;
      m.prisma.auditLog.findMany.mockImplementationOnce(
        () =>
          new Promise<never[]>((resolve) => {
            releaseFirst = resolve;
          }),
      );
      const firstPromise = recoverExpiredCompensationIntents(ORG, { now: t0 });
      await Promise.resolve();
      // Query travada sem progresso por 130s (> reserva de 60s): o
      // heartbeat mantém a janela da varredura em voo — a leitura
      // concorrente é throttled em vez de empilhar outra query condenada.
      await vi.advanceTimersByTimeAsync(130_000);
      const concurrent = await recoverExpiredCompensationIntents(ORG, { now: t0 + 130_000 });
      expect(concurrent).toMatchObject({ throttled: true, failed: false });
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(1);
      releaseFirst([]);
      const first = await firstPromise;
      expect(first).toMatchObject({ throttled: false, failed: false });
      // Heartbeat para no fim: a janela volta a ser só o throttle do
      // desfecho (60s do fim), sem renovação fantasma depois.
      await vi.advanceTimersByTimeAsync(61_000);
      const after = await recoverExpiredCompensationIntents(ORG, { now: t0 + 191_000 });
      expect(after).toMatchObject({ throttled: false, failed: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('event loop bloqueado atrasa heartbeat: reserva em voo não vence pelo relógio', async () => {
    vi.useFakeTimers();
    try {
      const t0 = Date.now();
      vi.setSystemTime(t0);
      let releaseFirst!: (rows: never[]) => void;
      m.prisma.auditLog.findMany.mockImplementationOnce(
        () =>
          new Promise<never[]>((resolve) => {
            releaseFirst = resolve;
          }),
      );
      const firstPromise = recoverExpiredCompensationIntents(ORG, { now: t0 });
      for (let i = 0; i < 20 && m.prisma.auditLog.findMany.mock.calls.length < 1; i++) {
        await Promise.resolve();
      }
      // CPU bloqueia o event loop por 130s: o relógio anda, mas nenhum
      // timer dispara (setSystemTime não avança timers) — o heartbeat
      // não renova. Ao destravar, a leitura concorrente não pode assumir
      // a janela e duplicar a varredura ainda em voo neste processo.
      vi.setSystemTime(t0 + 130_000);
      const concurrent = await recoverExpiredCompensationIntents(ORG, { now: t0 + 130_000 });
      expect(concurrent).toMatchObject({ throttled: true, failed: false });
      expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(1);
      releaseFirst([]);
      const first = await firstPromise;
      expect(first).toMatchObject({ throttled: false, failed: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('poda não apaga reserva em voo nem a sequência de falhas dela', async () => {
    const t0 = Date.now();
    // Falha sem progresso: sequência=1, retry em t0+5s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const failed = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(failed).toMatchObject({ failed: true, backlogRemaining: true });
    // Retry em t0+5s fica em voo (findMany pendente), reserva até t0+65s.
    let releaseRetry!: (rows: Array<Record<string, unknown>>) => void;
    m.prisma.auditLog.findMany.mockImplementationOnce(
      () =>
        new Promise<Array<Record<string, unknown>>>((resolve) => {
          releaseRetry = resolve;
        }),
    );
    const retryPromise = recoverExpiredCompensationIntents(ORG, { now: t0 + 5_000 });
    await Promise.resolve();
    // Outra org varre em t0+200s: a poda não pode apagar a reserva em voo
    // da ORG (nextAllowedAt+60s já passou) nem a sequência=1 guardada nela.
    await recoverExpiredCompensationIntents('org-b', { now: t0 + 200_000 });
    // A varredura em voo falha sem progresso de novo: sequência 1→2, espera
    // de 10s do fim (~t0+5s) — não 5s como se a sequência tivesse sumido.
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    releaseRetry([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    const retry = await retryPromise;
    expect(retry).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    const calls = m.prisma.auditLog.findMany.mock.calls.length;
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(tooSoon).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(calls);
  });

  it('conta count real do delete, não tentados (outra instância removeu antes)', async () => {
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.auditLog.deleteMany.mockImplementation(async ({ where }: any) => ({
      count: where.action === 'PENDING' ? 0 : 1,
    }));
    const recovered = await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(recovered).toMatchObject({ recoveredOrphans: 0, pendingScanned: 1, throttled: false });
  });

  it('multi-instância: trava contended (outra instância varrendo) é throttled sem varrer', async () => {
    const t0 = Date.now();
    m.lock.acquire.mockResolvedValueOnce({
      runId: 'lock-other',
      acquired: false,
      reason: 'contended',
      renew: m.lock.renew,
      release: m.lock.release,
    });
    const contended = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(contended).toMatchObject({ throttled: true, failed: false });
    expect(m.lock.acquire).toHaveBeenCalledWith(`compensation-intent-recovery:${ORG}`, 60);
    expect(m.prisma.auditLog.findMany).not.toHaveBeenCalled();
    // Janela local curta: em 5s tenta de novo (a outra pode ter acabado
    // com backlog) em vez de ficar 60s cega nesta instância.
    const retry = await recoverExpiredCompensationIntents(ORG, { now: t0 + 5_000 });
    expect(retry).toMatchObject({ throttled: false, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalled();
  });

  it('multi-instância: Redis indisponível não bloqueia a recuperação (fail-open idempotente)', async () => {
    m.lock.acquire.mockResolvedValueOnce({
      runId: 'lock-down',
      acquired: false,
      reason: 'redis-unavailable',
      renew: m.lock.renew,
      release: m.lock.release,
    });
    const result = await recoverExpiredCompensationIntents(ORG, { now: Date.now() });
    // Deletes são idempotentes: expor órfão por falta de trava é pior
    // que uma varredura duplicada rara durante outage do Redis.
    expect(result).toMatchObject({ throttled: false, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalled();
  });

  it('multi-instância: desfecho compartilha a janela via TTL da trava (throttle/backoff somam)', async () => {
    const t0 = Date.now();
    // Sem backlog: janela compartilhada de 60s (outra instância não
    // varre já na leitura seguinte só porque o throttle dela é local).
    await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(m.lock.renew).toHaveBeenCalledWith(60);
    expect(m.lock.release).not.toHaveBeenCalled();
    // Falha com restante conhecido: janela compartilhada de 5s.
    __resetCompensationRecoveryThrottleForTests();
    m.lock.renew.mockClear();
    m.prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ]);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const failed = await recoverExpiredCompensationIntents(ORG, { now: t0 + 120_000 });
    expect(failed).toMatchObject({ failed: true, backlogRemaining: true });
    expect(m.lock.renew).toHaveBeenLastCalledWith(5);
  });

  it('multi-instância: sequência de falhas compartilhada sobrevive a restart/outra instância', async () => {
    const t0 = Date.now();
    const orphan = [
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ];
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const first = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(first).toMatchObject({ failed: true, backlogRemaining: true });
    expect(m.redis.store.get(`compensation-intent-recovery-failures:${ORG}`)).toMatch(/^1:/);
    // Restart/outra instância: memória local zerada, sequência não.
    __resetCompensationRecoveryThrottleForTests();
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const second = await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(second).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    expect(m.redis.store.get(`compensation-intent-recovery-failures:${ORG}`)).toMatch(/^2:/);
    // 2ª falha compartilhada espera 10s, não volta ao retry rápido de 5s.
    const calls = m.prisma.auditLog.findMany.mock.calls.length;
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(tooSoon).toMatchObject({ throttled: true, failed: false });
    expect(m.prisma.auditLog.findMany).toHaveBeenCalledTimes(calls);
    m.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const recovered = await recoverExpiredCompensationIntents(ORG, { now: t0 + 17_000 });
    expect(recovered).toMatchObject({ throttled: false, failed: false });
    // Sucesso/progresso limpa a sequência compartilhada.
    expect(m.redis.store.has(`compensation-intent-recovery-failures:${ORG}`)).toBe(false);
  });

  it('multi-instância: falha ao gravar sequência compartilhada cai p/ sequência local', async () => {
    const t0 = Date.now();
    const orphan = [
      {
        id: 'intent-orphan',
        actorId: null,
        details: JSON.stringify({ v: 1, kind: 'report', targetIds: ['rep-orphan'] }),
      },
    ];
    m.redis.eval.mockRejectedValueOnce(new Error('redis caiu no desfecho'));
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const first = await recoverExpiredCompensationIntents(ORG, { now: t0 });
    expect(first).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    // Redis volta: piso local (1) faz a próxima ser a 2ª, espera de 10s.
    m.prisma.auditLog.findMany.mockResolvedValueOnce(orphan);
    m.prisma.report.deleteMany.mockRejectedValueOnce(new Error('db degradado'));
    const second = await recoverExpiredCompensationIntents(ORG, { now: t0 + 6_000 });
    expect(second).toMatchObject({ failed: true, backlogRemaining: true, throttled: false });
    expect(m.redis.store.get(`compensation-intent-recovery-failures:${ORG}`)).toMatch(/^2:/);
    const tooSoon = await recoverExpiredCompensationIntents(ORG, { now: t0 + 12_000 });
    expect(tooSoon).toMatchObject({ throttled: true, failed: false });
  });

  it('force ignora a trava distribuída (bypass explícito, como o throttle local)', async () => {
    await recoverExpiredCompensationIntents(ORG, { force: true });
    expect(m.lock.acquire).not.toHaveBeenCalled();
    expect(m.redis.eval).not.toHaveBeenCalled();
    expect(m.redis.del).not.toHaveBeenCalled();
  });
});

describe('registro de organizações p/ varredura em escala', () => {
  it('create registra a organização vencendo após a graça, sem bloquear a escrita se o Redis falhar', async () => {
    const before = Date.now();
    await createCompensationIntent({ organizationId: ORG, kind: 'report', targetIds: ['rep-1'] });
    expect(m.redis.zadd).toHaveBeenCalledTimes(1);
    const [key, flag, score, member] = m.redis.zadd.mock.calls[0] as unknown[];
    expect(key).toBe('compensation-intent-recovery-orgs');
    expect(flag).toBe('LT');
    expect(member).toBe(ORG);
    expect(Number(score)).toBeGreaterThanOrEqual(before + COMPENSATION_GRACE_MS);
    expect(Number(score)).toBeLessThanOrEqual(Date.now() + COMPENSATION_GRACE_MS);

    m.redis.zadd.mockRejectedValueOnce(new Error('redis fora'));
    await expect(
      createCompensationIntent({ organizationId: ORG, kind: 'report', targetIds: ['rep-2'] }),
    ).resolves.toMatchObject({ id: 'intent-1' });
  });

  it('claim atômico de vencidas avança score p/ lease (réplica/lote seguinte não repete nem faminta)', async () => {
    m.redis.eval.mockResolvedValueOnce(['org-a', '302000', 'org-b', '302000']);
    await expect(claimDueCompensationIntentOrganizations(2_000, 200)).resolves.toEqual([
      { organizationId: 'org-a', dueAt: 302_000 },
      { organizationId: 'org-b', dueAt: 302_000 },
    ]);
    const [script, numKeys, key, mode, now, limit, leaseUntil] = m.redis.eval.mock
      .calls[0] as unknown[];
    expect(String(script)).toContain('zrangebyscore');
    expect(String(script)).toContain('zadd');
    expect(numKeys).toBe(1);
    expect(key).toBe('compensation-intent-recovery-orgs');
    expect(mode).toBe('claim');
    expect(Number(now)).toBe(2_000);
    expect(Number(limit)).toBe(200);
    expect(Number(leaseUntil)).toBe(302_000);
    m.redis.eval.mockRejectedValueOnce(new Error('redis fora'));
    await expect(claimDueCompensationIntentOrganizations(2_000, 200)).resolves.toBeNull();
  });

  it('forget só remove se o score observado não mudou (registro novo não é apagado)', async () => {
    await forgetCompensationIntentOrganization(ORG, 1_000);
    const [script, numKeys, key, mode, score, member] = m.redis.eval.mock.calls[0] as unknown[];
    expect(String(script)).toContain('zscore');
    expect(numKeys).toBe(1);
    expect(key).toBe('compensation-intent-recovery-orgs');
    expect(mode).toBe('forget');
    expect(Number(score)).toBe(1_000);
    expect(member).toBe(ORG);
  });

  it('register direto usa LT (vencimento mais cedo vence) e nunca lança', async () => {
    await registerCompensationIntentOrganization(ORG, 5_000);
    expect(m.redis.zadd).toHaveBeenCalledWith(
      'compensation-intent-recovery-orgs',
      'LT',
      5_000,
      ORG,
    );
    m.redis.zadd.mockRejectedValueOnce(new Error('redis fora'));
    await expect(registerCompensationIntentOrganization(ORG, 5_000)).resolves.toBeUndefined();
  });

  it('claim da varredura completa é NX com TTL horário; já reivindicada devolve false', async () => {
    await expect(claimCompensationIntentFullSweep(2_000)).resolves.toBe(true);
    expect(m.redis.set).toHaveBeenCalledWith(
      'compensation-intent-recovery-full-sweep',
      '2000',
      'PX',
      60 * 60_000,
      'NX',
    );
    m.redis.set.mockResolvedValueOnce(null);
    await expect(claimCompensationIntentFullSweep(3_000)).resolves.toBe(false);
  });
});

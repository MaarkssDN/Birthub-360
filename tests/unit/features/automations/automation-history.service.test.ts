import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditCreateMock = vi.fn();
// Linhas já gravadas no AuditLog (inclusive por instância antiga, versões
// mistas): a trava de duplicação consulta findMany antes de gravar o canônico.
const auditRows: Array<Record<string, any>> = [];
const auditFindManyMock = vi.fn(async ({ where }: any) =>
  auditRows
    .filter(
      (row) =>
        row.tenantId === where.tenantId &&
        row.entity === where.entity &&
        row.entityId === where.entityId &&
        row.action === where.action &&
        (!where.timestamp?.gte || row.timestamp >= where.timestamp.gte) &&
        (!where.details?.contains || String(row.details).includes(where.details.contains)),
    )
    .sort((a, b) => b.timestamp - a.timestamp),
);
const auditFindManyMock = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    auditLog: {
      create: (...args: unknown[]) => auditCreateMock(...args),
      findMany: (...args: unknown[]) => auditFindManyMock(...args),
      findMany: async ({ where }: any) =>
        auditRows
          .filter(
            (row) =>
              row.tenantId === where.tenantId &&
              row.entity === where.entity &&
              row.entityId === where.entityId &&
              row.action === where.action &&
              row.timestamp >= where.timestamp.gte &&
              String(row.details).includes(where.details.contains),
          )
          .sort((a, b) => b.timestamp - a.timestamp),
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (let i = auditRows.length - 1; i >= 0; i--) {
          const row = auditRows[i];
          if (
            row.id === where.id &&
            row.tenantId === where.tenantId &&
            row.entity === where.entity &&
            row.entityId === where.entityId &&
            row.action === where.action
          ) {
            auditRows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
  },
}));

// Redis simulado só para a durabilidade do flush: contador/cauda/descritor/
// claim em Map, sobrevivendo ao "restart" (__reset limpa só o estado local).
const redisState = vi.hoisted(() => ({
  configured: false,
  store: new Map<string, string>(),
  counter: 0,
  expiry: 0,
  // Deslocamento do relógio do Redis vs local (clock skew no claim/janela).
  timeOffsetMs: 0,
  // Falha só do contador (transição Redis→memória no meio da janela).
  failCounter: false,
  // Janela legada pré-alinhamento: expira N ms após a 1ª ocorrência.
  legacyExpiryOffsetMs: null as number | null,
}));

vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisState.configured;
  },
  cacheConnection: {
    eval: async (script: string, _numKeys: number, ...args: string[]) => {
      if (script.includes('INCR')) {
        if (redisState.failCounter) throw new Error('Redis indisponível (mock)');
        const [counterKey, , tailPrefix, descriptorPrefix, descriptor] = args;
        redisState.counter += 1;
        if (redisState.counter === 1) {
          // Janela alinhada ao bucket do relógio do Redis, como o Lua real.
          const redisNow = Date.now() + redisState.timeOffsetMs;
          redisState.expiry =
            redisState.legacyExpiryOffsetMs !== null
              ? Date.now() + redisState.legacyExpiryOffsetMs
              : (Math.floor(redisNow / 60_000) + 1) * 60_000;
          redisState.store.set(`${descriptorPrefix}${redisState.expiry}`, descriptor);
        }
        redisState.store.set(
          `${tailPrefix}${redisState.expiry}`,
          String(redisState.counter),
        );
        void counterKey;
        return [redisState.counter, redisState.expiry];
      }
      // Claim do fechamento.
      const [claimKey, tailKey, expiresAt] = args;
      const existing = redisState.store.get(claimKey);
      if (existing === 'done') return -2;
      if (Date.now() + redisState.timeOffsetMs < Number(expiresAt) + 25) return -3;
      if (existing) return -1;
      redisState.store.set(claimKey, '1');
      const tail = redisState.store.get(tailKey);
      return tail ? Number(tail) : 0;
    },
    scan: async () => [
      '0',
      [...redisState.store.keys()].filter((key) => key.includes(':descriptor:')),
    ],
    get: async (key: string) => redisState.store.get(key) ?? null,
    set: async (key: string, value: string) => {
      redisState.store.set(key, value);
      return 'OK';
    },
    del: async (...keys: string[]) => {
      let removed = 0;
      for (const key of keys) if (redisState.store.delete(key)) removed += 1;
      return removed;
    },
  },
}));

const { automationHistoryService } = await import(
  '../../../../src/features/automations/automation-history.service.js'
);

describe('automationHistoryService — sanitização de AuditLog.details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreateMock.mockResolvedValue({ id: 'audit-1' });
  });

  it('mascara PII em eventData/actionConfig/error, redacta segredos e preserva chaves do scanner', async () => {
    const startedAt = new Date('2026-12-01T10:00:00.000Z');
    const finishedAt = new Date('2026-12-01T10:00:01.000Z');

    await automationHistoryService.record({
      automationId: 'auto-1',
      automationName: 'Notificar estagnação',
      organizationId: 'org-1',
      correlationId: 'corr-1',
      trigger: 'Lead estagnado',
      entity: 'Lead',
      entityId: 'lead-123',
      action: 'Notificar equipe',
      actionConfig: {
        credential: 'cred-secreta',
        contactEmail: 'titular@example.com',
      },
      eventData: {
        owner: 'vendedor@example.com',
        phone: '(11) 98765-4321',
        cpf: '123.456.789-09',
        streakKey: '2026-11-25T12:00:00.000Z',
      },
      status: 'success',
      startedAt,
      finishedAt,
      error: 'Falha ao enviar para titular@example.com (Bearer tok_real_123456)',
    });

    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const rawDetails = auditCreateMock.mock.calls[0][0].data.details as string;
    const details = JSON.parse(rawDetails);

    expect(rawDetails).not.toContain('titular@example.com');
    expect(rawDetails).not.toContain('vendedor@example.com');
    expect(rawDetails).not.toContain('123.456.789-09');
    expect(rawDetails).not.toContain('98765-4321');
    expect(rawDetails).not.toContain('cred-secreta');
    expect(rawDetails).not.toContain('tok_real_123456');

    expect(details.actionConfigSnapshot.credential).toBe('[REDACTED]');
    expect(details.actionConfigSnapshot.contactEmail).toBe('[EMAIL_OCULTO]');
    expect(details.eventData.owner).toBe('[EMAIL_OCULTO]');
    expect(details.eventData.cpf).toBe('[CPF_OCULTO]');
    expect(details.eventData.phone).toContain('[TELEFONE_OCULTO]');
    expect(details.error).toContain('[EMAIL_OCULTO]');

    // Contrato de consulta do stagnation-scanner.service.ts (`contains` em string JSON)
    expect(rawDetails).toContain('"entityId":"lead-123"');
    expect(rawDetails).toContain('"streakKey":"2026-11-25T12:00:00.000Z"');
    expect(rawDetails).toContain('"status":"success"');
  });
});

describe('automationHistoryService — volume de skips de replay', () => {
  const base = {
    automationId: 'auto-1',
    automationName: 'Regra',
    organizationId: 'org-1',
    trigger: 'Lead criado',
    entity: 'Lead',
    entityId: 'lead-1',
    action: 'Notificar equipe',
    actionConfig: { body: 'x'.repeat(400) },
    eventData: { blob: 'y'.repeat(400) },
    startedAt: new Date('2026-12-18T21:45:00.000Z'),
    finishedAt: new Date('2026-12-18T21:45:00.000Z'),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    auditRows.length = 0;
    auditCreateMock.mockResolvedValue({ id: 'audit-1' });
    redisState.configured = false;
    redisState.store.clear();
    redisState.counter = 0;
    redisState.expiry = 0;
    redisState.timeOffsetMs = 0;
    redisState.failCounter = false;
    redisState.legacyExpiryOffsetMs = null;
    const mod = await import(
      '../../../../src/features/automations/automation-history.service.js'
    );
    mod.__resetAutomationSkipHistoryForTests();
  });

  it('replay duplicado em massa grava 1ª e cada 100ª, com magnitude e sem snapshots', async () => {
    for (let i = 0; i < 205; i++) {
      await automationHistoryService.record({
        ...base,
        correlationId: `corr-${i}`,
        status: 'skipped_duplicate',
        claim: 'duplicate',
        idempotencyKey: 'a'.repeat(64),
        reason: 'mesmo evento já processado dentro da janela de dedupe',
      });
    }
    expect(auditCreateMock).toHaveBeenCalledTimes(3);
    const counts = auditCreateMock.mock.calls.map(
      (call) => JSON.parse(call[0].data.details).skipSampling.occurrenceCount,
    );
    expect(counts).toEqual([1, 100, 200]);
    const sampled = JSON.parse(auditCreateMock.mock.calls[1][0].data.details);
    expect(sampled.skipSampling.suppressedSinceLastRecord).toBe(99);
    // Amostras gravam com id determinístico fingerprint+janela+contagem.
    const sampleIds = auditCreateMock.mock.calls.map((call) => call[0].data.id as string);
    for (const id of sampleIds) expect(id).toMatch(/^skipsample_[0-9a-f]{64}$/);
    expect(new Set(sampleIds).size).toBe(3);
    expect(sampled.actionConfigSnapshot).toBeNull();
    expect(sampled.eventData).toBeNull();
    expect(sampled.idempotencyKey).toBe('a'.repeat(64));
  });

  it('cauda da janela ganha fechamento com magnitude final (replay para em 50 e em 150)', async () => {
    vi.useFakeTimers();
    try {
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: 'd'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      // Só a 1ª amostra antes do fim da janela; 2–50 ainda suprimidas.
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      const closing50 = JSON.parse(auditCreateMock.mock.calls[1][0].data.details);
      expect(closing50.skipSampling).toMatchObject({
        occurrenceCount: 50,
        suppressedSinceLastRecord: 49,
        closing: true,
      });
      expect(closing50.actionConfigSnapshot).toBeNull();
      expect(closing50.eventData).toBeNull();

      // Nova janela: 150 ocorrências gravam 1, 100 e o fechamento da cauda.
      auditCreateMock.mockClear();
      for (let i = 0; i < 150; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr2-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(3);
      const closing150 = JSON.parse(auditCreateMock.mock.calls[2][0].data.details);
      expect(closing150.skipSampling).toMatchObject({
        occurrenceCount: 150,
        suppressedSinceLastRecord: 50,
        closing: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('janela terminando exatamente na amostra não gera fechamento duplicado', async () => {
    vi.useFakeTimers();
    try {
      for (let i = 0; i < 100; i++) {
        await automationHistoryService.record({
          ...base,
          correlationId: `corr-${i}`,
          status: 'skipped_cycle',
          reason: 'ciclo A->B->A',
        });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('processo morre antes do flush: recuperação grava o fechamento uma única vez', async () => {
    vi.useFakeTimers();
    try {
      redisState.configured = true;
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: 'e'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(1);

      // "Restart": estado local/timers somem; descritor+cauda ficam no Redis.
      const mod = await import(
        '../../../../src/features/automations/automation-history.service.js'
      );
      mod.__resetAutomationSkipHistoryForTests();
      await vi.advanceTimersByTimeAsync(61_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(1);

      const recovered = await mod.recoverExpiredAutomationSkipTails();
      expect(recovered).toBe(1);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      const closing = JSON.parse(auditCreateMock.mock.calls[1][0].data.details);
      expect(closing.skipSampling).toMatchObject({
        occurrenceCount: 50,
        suppressedSinceLastRecord: 49,
        closing: true,
        source: 'redis',
      });
      expect(closing.organizationId).toBeUndefined();
      expect(auditCreateMock.mock.calls[1][0].data.tenantId).toBe('org-1');

      // Segunda varredura não duplica (descritor limpo/marca done).
      expect(await mod.recoverExpiredAutomationSkipTails()).toBe(0);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('morte após gravar e antes do done: recuperação colide na PK e não duplica o fechamento', async () => {
    vi.useFakeTimers();
    try {
      redisState.configured = true;
      // AuditLog simulado com PK: segundo create com o mesmo id = P2002.
      const writtenIds = new Set<string>();
      auditCreateMock.mockImplementation(async ({ data }: any) => {
        if (data.id) {
          if (writtenIds.has(data.id)) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          writtenIds.add(data.id);
        }
        return { id: data.id ?? 'audit-1' };
      });
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: 'f'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      const mod = await import(
        '../../../../src/features/automations/automation-history.service.js'
      );
      mod.__resetAutomationSkipHistoryForTests();
      await vi.advanceTimersByTimeAsync(61_000);

      // Fotografa descritor/cauda para simular a marca `done` perdida.
      const descriptorEntry = [...redisState.store.entries()].find(([key]) =>
        key.includes(':descriptor:'),
      );
      const tailEntry = [...redisState.store.entries()].find(([key]) =>
        key.includes(':tail:'),
      );
      expect(descriptorEntry).toBeDefined();
      expect(tailEntry).toBeDefined();

      expect(await mod.recoverExpiredAutomationSkipTails()).toBe(1);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      const closingId = auditCreateMock.mock.calls[1][0].data.id as string;
      expect(closingId).toMatch(/^skipclosing_[0-9a-f]{64}$/);

      // Processo gravou e morreu antes do done: descritor/cauda voltam, claim some.
      redisState.store.set(descriptorEntry![0], descriptorEntry![1]);
      redisState.store.set(tailEntry![0], tailEntry![1]);
      for (const key of [...redisState.store.keys()]) {
        if (key.includes(':flush:')) redisState.store.delete(key);
      }
      expect(await mod.recoverExpiredAutomationSkipTails()).toBe(1);
      // Tentou de novo com o MESMO id determinístico e colidiu na PK:
      // nenhuma linha nova, descritor limpo na sequência.
      expect(auditCreateMock).toHaveBeenCalledTimes(3);
      expect(auditCreateMock.mock.calls[2][0].data.id).toBe(closingId);
      // 2 ids gravados: a amostra da 1ª ocorrência + o fechamento (sem duplicar).
      expect(writtenIds.size).toBe(2);
      expect(
        [...redisState.store.keys()].some((key) => key.includes(':descriptor:')),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('relógio local adiantado não reivindica cauda não-final (claim -3 reagenda)', async () => {
    vi.useFakeTimers();
    try {
      redisState.configured = true;
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '9'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      // Redis 2min atrás do relógio local: timer dispara, claim recusa (-3).
      redisState.timeOffsetMs = -120_000;
      await vi.advanceTimersByTimeAsync(61_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      // Relógio realinha: retry do claim grava o fechamento uma única vez.
      redisState.timeOffsetMs = 0;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      const closing = JSON.parse(auditCreateMock.mock.calls[1][0].data.details);
      expect(closing.skipSampling).toMatchObject({ occurrenceCount: 50, closing: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('fingerprint distinto (outro tenant/chave) grava a própria 1ª ocorrência', async () => {
    const skip = {
      ...base,
      correlationId: 'corr-1',
      status: 'skipped_duplicate' as const,
      claim: 'duplicate' as const,
      idempotencyKey: 'b'.repeat(64),
      reason: 'dedupe',
    };
    await automationHistoryService.record(skip);
    await automationHistoryService.record(skip);
    await automationHistoryService.record({ ...skip, organizationId: 'org-2' });
    await automationHistoryService.record({ ...skip, idempotencyKey: 'c'.repeat(64) });
    expect(auditCreateMock).toHaveBeenCalledTimes(3);
  });

  it('fallback memória: restart/outra instância na mesma janela não duplica a amostra (PK determinística)', async () => {
    vi.useFakeTimers();
    try {
      // Meio do bucket de 60s: janela de memória alinhada ao relógio.
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const writtenIds = new Set<string>();
      auditCreateMock.mockImplementation(async ({ data }: any) => {
        if (data.id) {
          if (writtenIds.has(data.id)) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          writtenIds.add(data.id);
        }
        return { id: data.id ?? 'audit-1' };
      });
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '7'.repeat(64),
        reason: 'dedupe',
      };
      await automationHistoryService.record({ ...skip, correlationId: 'corr-a' });
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      const sampleId = auditCreateMock.mock.calls[0][0].data.id as string;
      expect(sampleId).toMatch(/^skipsample_[0-9a-f]{64}$/);

      // "Restart"/outra instância sem Redis: contagem local zera, elege a
      // própria 1ª na MESMA janela — mesmo id, colide na PK, sem duplicar
      // e sem lançar para o chamador.
      const mod = await import(
        '../../../../src/features/automations/automation-history.service.js'
      );
      mod.__resetAutomationSkipHistoryForTests();
      await automationHistoryService.record({ ...skip, correlationId: 'corr-b' });
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      expect(auditCreateMock.mock.calls[1][0].data.id).toBe(sampleId);
      expect(writtenIds.size).toBe(1);

      // Fechamento da cauda sai no fim do bucket (30s depois, não 60s da
      // 1ª ocorrência) e também deduplica pelo id determinístico.
      for (let i = 0; i < 49; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-c-${i}` });
      }
      await vi.advanceTimersByTimeAsync(31_000);
      const closingCall = auditCreateMock.mock.calls.at(-1);
      const closing = JSON.parse(closingCall[0].data.details);
      expect(closing.skipSampling).toMatchObject({
        occurrenceCount: 50,
        suppressedSinceLastRecord: 49,
        closing: true,
        source: 'memory',
      });
      expect(closingCall[0].data.id).toMatch(/^skipclosing_[0-9a-f]{64}$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('transição Redis→memória na mesma janela não duplica amostra nem fechamento e soma a magnitude', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const writtenIds = new Set<string>();
      auditCreateMock.mockImplementation(async ({ data }: any) => {
        if (data.id) {
          if (writtenIds.has(data.id)) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          writtenIds.add(data.id);
        }
        return { id: data.id ?? 'audit-1' };
      });
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '8'.repeat(64),
        reason: 'dedupe',
      };
      redisState.configured = true;
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-r-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      const sampleId = auditCreateMock.mock.calls[0][0].data.id as string;

      // Redis cai no meio do bucket: fallback conta do zero, elege a própria
      // 1ª — mesma janela alinhada, mesmo id, colide na PK sem duplicar.
      redisState.failCounter = true;
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-m-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      expect(auditCreateMock.mock.calls[1][0].data.id).toBe(sampleId);
      expect(writtenIds.size).toBe(1);

      // Um único fechamento, magnitude somada dos dois lados (50+50).
      await vi.advanceTimersByTimeAsync(31_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(3);
      const closing = JSON.parse(auditCreateMock.mock.calls[2][0].data.details);
      expect(closing.skipSampling).toMatchObject({
        occurrenceCount: 100,
        suppressedSinceLastRecord: 99,
        closing: true,
        source: 'mixed',
      });
      expect(writtenIds.size).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('transição memória→Redis na mesma janela não duplica amostra nem fechamento e soma a magnitude', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const writtenIds = new Set<string>();
      auditCreateMock.mockImplementation(async ({ data }: any) => {
        if (data.id) {
          if (writtenIds.has(data.id)) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          writtenIds.add(data.id);
        }
        return { id: data.id ?? 'audit-1' };
      });
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '6'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-m-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      const sampleId = auditCreateMock.mock.calls[0][0].data.id as string;

      // Redis volta no meio do bucket: contador nasce na mesma janela
      // alinhada, a 1ª dele colide com a amostra da memória.
      redisState.configured = true;
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-r-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      expect(auditCreateMock.mock.calls[1][0].data.id).toBe(sampleId);
      expect(writtenIds.size).toBe(1);

      await vi.advanceTimersByTimeAsync(31_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(3);
      const closing = JSON.parse(auditCreateMock.mock.calls[2][0].data.details);
      expect(closing.skipSampling).toMatchObject({
        occurrenceCount: 100,
        suppressedSinceLastRecord: 99,
        closing: true,
        source: 'mixed',
      });
      expect(writtenIds.size).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skew dentro do bucket e janela legada do Redis deduplicam na transição', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const writtenIds = new Set<string>();
      auditCreateMock.mockImplementation(async ({ data }: any) => {
        if (data.id) {
          if (writtenIds.has(data.id)) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          writtenIds.add(data.id);
        }
        return { id: data.id ?? 'audit-1' };
      });
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '5'.repeat(64),
        reason: 'dedupe',
      };
      // Redis 10s adiantado, ainda no mesmo bucket: janela expira no mesmo
      // fim de bucket que a memória enxerga.
      redisState.configured = true;
      redisState.timeOffsetMs = 10_000;
      // Janela legada pré-alinhamento expirando 15s depois do bucket.
      redisState.legacyExpiryOffsetMs = 45_000;
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-r-${i}` });
      }
      const sampleId = auditCreateMock.mock.calls[0][0].data.id as string;

      redisState.failCounter = true;
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-m-${i}` });
      }
      expect(auditCreateMock.mock.calls[1][0].data.id).toBe(sampleId);
      expect(writtenIds.size).toBe(1);

      // Fechamento espera a expiração real legada (21:46:15), não o bucket.
      await vi.advanceTimersByTimeAsync(31_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(3);
      const closing = JSON.parse(auditCreateMock.mock.calls[2][0].data.details);
      expect(closing.skipSampling).toMatchObject({
        occurrenceCount: 100,
        suppressedSinceLastRecord: 99,
        closing: true,
        source: 'mixed',
      });
      expect(writtenIds.size).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });


  // Versões mistas: instância antiga grava com id pela expiração arbitrária
  // legada; a nova, com identidade canônica — sem a trava, duplicava.
  const legacyFingerprint = (idempotencyKey: string) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          'org-1',
          'auto-1',
          'skipped_duplicate',
          'Lead',
          'lead-1',
          'Lead criado',
          idempotencyKey,
          'dedupe',
        ]),
      )
      .digest('hex');
  const legacyRow = (
    id: string,
    idempotencyKey: string,
    closing: boolean,
    occurrenceCount: number,
    timestamp: Date,
  ) => ({
    id,
    tenantId: 'org-1',
    entity: 'Automation',
    entityId: 'auto-1',
    action: 'AUTOMATION_EXECUTION',
    timestamp,
    details: JSON.stringify({
      automationId: 'auto-1',
      trigger: 'Lead criado',
      entity: 'Lead',
      entityId: 'lead-1',
      status: 'skipped_duplicate',
      idempotencyKey,
      reason: 'dedupe',
      skipSampling: { occurrenceCount, closing },
    }),
  });

  it('versões mistas: amostra e fechamento legados suprimem os canônicos em memória', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '4'.repeat(64),
        reason: 'dedupe',
      };
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      const legacyExpiry = new Date('2026-12-18T21:46:15.000Z').getTime();
      // Instância antiga no Redis legado já gravou a amostra da 1ª ocorrência.
      auditRows.push(
        legacyRow(
          `skipsample_${createHash('sha256').update(`${fingerprint}:${legacyExpiry}:1`).digest('hex')}`,
          skip.idempotencyKey,
          false,
          1,
          new Date('2026-12-18T21:45:15.000Z'),
        ),
      );
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      // Amostra canônica suprimida: nenhuma linha nova.
      expect(auditCreateMock).toHaveBeenCalledTimes(0);

      // Fim do bucket: fechamento em memória aguarda o escritor legado.
      await vi.advanceTimersByTimeAsync(31_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(0);
      // Instância antiga fecha na expiração legada com id arbitrário.
      auditRows.push(
        legacyRow(
          `skipclosing_${createHash('sha256').update(`${fingerprint}:${legacyExpiry}`).digest('hex')}`,
          skip.idempotencyKey,
          true,
          50,
          new Date('2026-12-18T21:46:15.000Z'),
        ),
      );
      await vi.advanceTimersByTimeAsync(31_000);
      // Reconferiu, achou o fechamento legado e não duplicou o canônico.
      expect(auditCreateMock).toHaveBeenCalledTimes(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('versões mistas: recuperação não duplica fechamento legado já gravado', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      redisState.configured = true;
      redisState.legacyExpiryOffsetMs = 45_000;
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '3'.repeat(64),
        reason: 'dedupe',
      };
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      const mod = await import(
        '../../../../src/features/automations/automation-history.service.js'
      );
      mod.__resetAutomationSkipHistoryForTests();
      await vi.advanceTimersByTimeAsync(61_000);
      // Instância antiga gravou o fechamento legado e morreu antes do done.
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      const legacyExpiry = new Date('2026-12-18T21:46:15.000Z').getTime();
      auditRows.push(
        legacyRow(
          `skipclosing_${createHash('sha256').update(`${fingerprint}:${legacyExpiry}`).digest('hex')}`,
          skip.idempotencyKey,
          true,
          50,
          new Date('2026-12-18T21:46:15.000Z'),
        ),
      );
      expect(await mod.recoverExpiredAutomationSkipTails()).toBe(1);
      // Só a amostra: fechamento canônico suprimido, descritor limpo.
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
      expect(
        [...redisState.store.keys()].some((key) => key.includes(':descriptor:')),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('versões mistas: fechamento legado da janela anterior não suprime o atual', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '2'.repeat(64),
        reason: 'dedupe',
      };
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      // Fechamento legado da janela anterior (expiração dentro do bucket atual
      // é da janela anterior; a atual expira depois das 21:46:00).
      const previousExpiry = new Date('2026-12-18T21:45:45.000Z').getTime();
      auditRows.push(
        legacyRow(
          `skipclosing_${createHash('sha256').update(`${fingerprint}:${previousExpiry}`).digest('hex')}`,
          skip.idempotencyKey,
          true,
          50,
          new Date('2026-12-18T21:45:45.000Z'),
        ),
      );
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      await vi.advanceTimersByTimeAsync(31_000);
      // Amostra + fechamento canônico da janela atual gravados normalmente.
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      const closing = JSON.parse(auditCreateMock.mock.calls[1][0].data.details);
      expect(closing.skipSampling).toMatchObject({ occurrenceCount: 50, closing: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('corrida simultânea: legado que commita durante a escrita canônica remove a amostra canônica', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '5'.repeat(64),
        reason: 'dedupe',
      };
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      const legacyExpiry = new Date('2026-12-18T21:46:15.000Z').getTime();
      const legacyId = `skipsample_${createHash('sha256')
        .update(`${fingerprint}:${legacyExpiry}:1`)
        .digest('hex')}`;
      // Consulta prévia não vê o legado; ele commita durante a escrita canônica.
      auditCreateMock.mockImplementationOnce(async ({ data }: any) => {
        auditRows.push(
          {
            id: data.id,
            tenantId: data.tenantId,
            entity: data.entity,
            entityId: data.entityId,
            action: data.action,
            timestamp: new Date(),
            details: data.details,
          },
          legacyRow(legacyId, skip.idempotencyKey, false, 1, new Date()),
        );
        return { id: data.id };
      });
      await automationHistoryService.record({ ...skip, correlationId: 'corr-race' });
      // Reconciliação imediata removeu só a canônica; resta a legada.
      expect(auditRows.map((row) => row.id)).toEqual([legacyId]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('corrida simultânea: legado que aparece após a reconferência imediata cai no retry', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '6'.repeat(64),
        reason: 'dedupe',
      };
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      const legacyExpiry = new Date('2026-12-18T21:46:15.000Z').getTime();
      const legacyId = `skipsample_${createHash('sha256')
        .update(`${fingerprint}:${legacyExpiry}:1`)
        .digest('hex')}`;
      auditCreateMock.mockImplementationOnce(async ({ data }: any) => {
        auditRows.push({
          id: data.id,
          tenantId: data.tenantId,
          entity: data.entity,
          entityId: data.entityId,
          action: data.action,
          timestamp: new Date(),
          details: data.details,
        });
        return { id: data.id };
      });
      await automationHistoryService.record({ ...skip, correlationId: 'corr-race-late' });
      expect(auditRows).toHaveLength(1);
      // Legado commita depois da reconferência imediata; retry de 1s reconcilia.
      auditRows.push(legacyRow(legacyId, skip.idempotencyKey, false, 1, new Date()));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(auditRows.map((row) => row.id)).toEqual([legacyId]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('corrida simultânea: fechamento legado durante a escrita remove o fechamento canônico', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T21:45:30.000Z'));
      const skip = {
        ...base,
        status: 'skipped_duplicate' as const,
        claim: 'duplicate' as const,
        idempotencyKey: '7'.repeat(64),
        reason: 'dedupe',
      };
      const fingerprint = legacyFingerprint(skip.idempotencyKey);
      const legacyExpiry = new Date('2026-12-18T21:46:15.000Z').getTime();
      const legacyId = `skipclosing_${createHash('sha256')
        .update(`${fingerprint}:${legacyExpiry}`)
        .digest('hex')}`;
      // 1ª chamada: amostra canônica (sem linha no mock). 2ª: fechamento
      // canônico, com o legado commitando durante a escrita.
      auditCreateMock
        .mockResolvedValueOnce({ id: 'audit-sample' })
        .mockImplementationOnce(async ({ data }: any) => {
          auditRows.push(
            {
              id: data.id,
              tenantId: data.tenantId,
              entity: data.entity,
              entityId: data.entityId,
              action: data.action,
              timestamp: new Date(),
              details: data.details,
            },
            legacyRow(
              legacyId,
              skip.idempotencyKey,
              true,
              50,
              new Date('2026-12-18T21:46:15.000Z'),
            ),
          );
          return { id: data.id };
        });
      for (let i = 0; i < 50; i++) {
        await automationHistoryService.record({ ...skip, correlationId: `corr-${i}` });
      }
      await vi.advanceTimersByTimeAsync(31_000);
      expect(auditCreateMock).toHaveBeenCalledTimes(2);
      expect(auditRows.map((row) => row.id)).toEqual([legacyId]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skip não-replay continua um registro por ocorrência, mas sem snapshots', async () => {
    for (let i = 0; i < 3; i++) {
      await automationHistoryService.record({
        ...base,
        correlationId: `corr-${i}`,
        status: 'skipped_rate_limited',
        reason: 'rate-limit excedido',
      });
    }
    expect(auditCreateMock).toHaveBeenCalledTimes(3);
    const details = JSON.parse(auditCreateMock.mock.calls[0][0].data.details);
    expect(details.actionConfigSnapshot).toBeNull();
    expect(details.eventData).toBeNull();
    expect(details.skipSampling).toBeNull();
  });
});

describe('automationHistoryService — união de status Clara×Dex (skip circuit/rate-limit)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreateMock.mockResolvedValue({ id: 'audit-1' });
  });

  it.each([
    ['skipped_circuit_open', 'circuit_open'],
    ['skipped_rate_limited', 'rate_limited'],
  ] as const)('record aceita status %s com reason estruturado', async (status, reason) => {
    const now = new Date('2026-12-18T18:00:00.000Z');
    await automationHistoryService.record({
      automationId: 'auto-1',
      automationName: 'Regra',
      organizationId: 'org-1',
      correlationId: 'corr-1',
      trigger: 'Lead criado',
      entity: 'Lead',
      entityId: 'lead-1',
      action: 'Notificar',
      actionConfig: {},
      status,
      reason,
      startedAt: now,
      finishedAt: now,
    });
    const details = JSON.parse(auditCreateMock.mock.calls[0][0].data.details as string);
    expect(details.status).toBe(status);
    expect(details.reason).toBe(reason);
    expect(auditCreateMock.mock.calls[0][0].data.tenantId).toBe('org-1');
  });

  it('list devolve skip circuit/rate-limit com reason, filtrando por tenant', async () => {
    auditFindManyMock.mockResolvedValueOnce([
    auditFindManyMock.mockResolvedValue([
      {
        id: 'a1',
        timestamp: new Date('2026-12-18T18:01:00.000Z'),
        details: JSON.stringify({ status: 'skipped_circuit_open', reason: 'circuit_open' }),
      },
      {
        id: 'a2',
        timestamp: new Date('2026-12-18T18:00:00.000Z'),
        details: JSON.stringify({ status: 'skipped_rate_limited', reason: 'rate_limited' }),
      },
    ]);
    const rows = await automationHistoryService.list('org-1', 'auto-1', 10);
    expect(auditFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'org-1', entityId: 'auto-1' }),
        take: 10,
      }),
    );
    expect(rows.map((r) => [r.status, r.reason])).toEqual([
      ['skipped_circuit_open', 'circuit_open'],
      ['skipped_rate_limited', 'rate_limited'],
    ]);
  });
});

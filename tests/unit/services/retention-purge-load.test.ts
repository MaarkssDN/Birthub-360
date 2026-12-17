import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  aiLogFindManyMock,
  aiLogDeleteManyMock,
  bitrixFindManyMock,
  bitrixDeleteManyMock,
  crmFindManyMock,
  crmDeleteManyMock,
  organizationFindManyMock,
} = vi.hoisted(() => ({
  aiLogFindManyMock: vi.fn(),
  aiLogDeleteManyMock: vi.fn(),
  bitrixFindManyMock: vi.fn(),
  bitrixDeleteManyMock: vi.fn(),
  crmFindManyMock: vi.fn(),
  crmDeleteManyMock: vi.fn(),
  organizationFindManyMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aILog: {
      findMany: aiLogFindManyMock,
      deleteMany: aiLogDeleteManyMock,
      count: vi.fn(async () => 7),
    },
    bitrixSyncLog: {
      findMany: bitrixFindManyMock,
      deleteMany: bitrixDeleteManyMock,
      count: vi.fn(async () => 5),
    },
    externalCrmSyncLog: {
      findMany: crmFindManyMock,
      deleteMany: crmDeleteManyMock,
      count: vi.fn(async () => 3),
    },
    organization: {
      findMany: organizationFindManyMock,
    },
  },
}));

import { requestContext } from '@/lib/async-context.js';
import { executeRetentionPurge } from '@/shared/services/retentionPurge.service.js';

beforeEach(() => {
  aiLogFindManyMock.mockReset();
  aiLogDeleteManyMock.mockReset();
  bitrixFindManyMock.mockReset();
  bitrixDeleteManyMock.mockReset();
  crmFindManyMock.mockReset();
  crmDeleteManyMock.mockReset();
  organizationFindManyMock.mockReset();

  organizationFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
  aiLogFindManyMock.mockResolvedValue([]);
  aiLogDeleteManyMock.mockResolvedValue({ count: 0 });
  bitrixFindManyMock.mockResolvedValue([]);
  bitrixDeleteManyMock.mockResolvedValue({ count: 0 });
  crmFindManyMock.mockResolvedValue([]);
  crmDeleteManyMock.mockResolvedValue({ count: 0 });
});

describe('Retention Purge & Log Archiving Service (DIV-AGENTE-01A-002)', () => {
  it('executa purga em múltiplos lotes (batching) até esgotar registros expirados em AILog, BitrixSyncLog e ExternalCrmSyncLog', async () => {
    aiLogFindManyMock
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ id: `ai-${i}` })))
      .mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ id: `ai-second-${i}` })))
      .mockResolvedValueOnce([]);

    aiLogDeleteManyMock
      .mockResolvedValueOnce({ count: 100 })
      .mockResolvedValueOnce({ count: 50 });

    bitrixFindManyMock
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ id: `bx-${i}` })))
      .mockResolvedValueOnce(Array.from({ length: 20 }, (_, i) => ({ id: `bx-second-${i}` })));
    bitrixDeleteManyMock
      .mockResolvedValueOnce({ count: 100 })
      .mockResolvedValueOnce({ count: 20 });

    crmFindManyMock
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ id: `crm-${i}` })))
      .mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => ({ id: `crm-second-${i}` })));
    crmDeleteManyMock
      .mockResolvedValueOnce({ count: 100 })
      .mockResolvedValueOnce({ count: 10 });

    const result = await executeRetentionPurge({
      batchSize: 100,
      sleepBetweenBatchesMs: 1,
      policy: { aiLogDays: 90, syncLogDays: 180 },
      now: new Date('2026-11-01T00:00:00Z'),
    });

    expect(result.deletedAILogs).toBe(150);
    expect(result.deletedBitrixSyncLogs).toBe(120);
    expect(result.deletedExternalCrmSyncLogs).toBe(110);
    expect(result.batchesExecuted).toBe(6);
    expect(result.cutoffDates.aiLog.toISOString()).toBe('2026-08-03T00:00:00.000Z');
  });

  it('filtra por tenant específico quando organizationId for providenciado', async () => {
    aiLogFindManyMock.mockResolvedValueOnce([{ id: 'ai-tenant-1' }]);
    aiLogDeleteManyMock.mockResolvedValueOnce({ count: 1 });

    const result = await executeRetentionPurge({
      organizationId: 'org-tenant-specific',
      batchSize: 50,
      sleepBetweenBatchesMs: 0,
    });

    expect(result.deletedAILogs).toBe(1);
    expect(aiLogFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-tenant-specific',
        }),
      }),
    );
  });

  it('isola falhas individuais de tabelas sem interromper o ciclo e as devolve em failures', async () => {
    aiLogFindManyMock.mockRejectedValueOnce(new Error('DB timeout AILog'));
    bitrixFindManyMock.mockRejectedValueOnce(new Error('DB timeout BitrixSyncLog'));
    crmFindManyMock.mockRejectedValueOnce(new Error('DB timeout ExternalCrmSyncLog'));

    const result = await executeRetentionPurge({ sleepBetweenBatchesMs: 0 });

    expect(result.deletedAILogs).toBe(0);
    expect(result.deletedBitrixSyncLogs).toBe(0);
    expect(result.deletedExternalCrmSyncLogs).toBe(0);
    expect(result.failures).toEqual([
      { table: 'AILog', organizationId: 'org-1' },
      { table: 'BitrixSyncLog', organizationId: 'org-1' },
      { table: 'ExternalCrmSyncLog', organizationId: 'org-1' },
    ]);
  });

  it('uma tabela com falha não impede as demais da mesma organização', async () => {
    aiLogFindManyMock.mockRejectedValueOnce(new Error('DB timeout AILog'));
    bitrixFindManyMock.mockResolvedValueOnce([{ id: 'bx-1' }]);
    bitrixDeleteManyMock.mockResolvedValueOnce({ count: 1 });

    const result = await executeRetentionPurge({ sleepBetweenBatchesMs: 0 });

    expect(result.deletedBitrixSyncLogs).toBe(1);
    expect(result.failures).toEqual([{ table: 'AILog', organizationId: 'org-1' }]);
  });

  it('falha ao listar organizações é reportada e nada é apagado', async () => {
    organizationFindManyMock.mockRejectedValueOnce(new Error('DB indisponível'));

    const result = await executeRetentionPurge({ sleepBetweenBatchesMs: 0 });

    expect(result.failures).toEqual([{ table: 'Organization', organizationId: null }]);
    expect(aiLogFindManyMock).not.toHaveBeenCalled();
    expect(aiLogDeleteManyMock).not.toHaveBeenCalled();
  });

  it('ciclo sem erro devolve failures vazio', async () => {
    const result = await executeRetentionPurge({ sleepBetweenBatchesMs: 0 });
    expect(result.failures).toEqual([]);
  });
});

// AILog e ExternalCrmSyncLog têm FORCE ROW LEVEL SECURITY: fora de requestContext.run({ tenantId })
// o banco devolve 0 linhas e o purge não apaga nada (DEBT-0021). Estes testes simulam isso.
describe('Retention Purge — isolamento entre tenants (A/B) e contexto de tenant', () => {
  type Row = { id: string; organizationId: string };
  const NOW = new Date('2026-12-01T00:00:00Z');

  /** Banco falso com RLS: só enxerga/apaga linhas do tenant que está em requestContext. */
  function installRlsFakeDb() {
    const tables: Record<'ai' | 'bitrix' | 'crm', Row[]> = {
      ai: [
        { id: 'ai-A1', organizationId: 'org-A' },
        { id: 'ai-A2', organizationId: 'org-A' },
        { id: 'ai-B1', organizationId: 'org-B' },
      ],
      bitrix: [
        { id: 'bx-A1', organizationId: 'org-A' },
        { id: 'bx-B1', organizationId: 'org-B' },
      ],
      crm: [
        { id: 'crm-A1', organizationId: 'org-A' },
        { id: 'crm-B1', organizationId: 'org-B' },
      ],
    };
    const callsWithoutTenant: string[] = [];

    const visible = (key: keyof typeof tables) => {
      const tenantId = requestContext.getStore()?.tenantId;
      if (!tenantId) callsWithoutTenant.push(key);
      return tables[key].filter((r) => r.organizationId === tenantId);
    };
    const wire = (key: keyof typeof tables, find: typeof aiLogFindManyMock, del: typeof aiLogDeleteManyMock) => {
      find.mockImplementation(async (args: { where: { organizationId: string } }) =>
        visible(key)
          .filter((r) => r.organizationId === args.where.organizationId)
          .map((r) => ({ id: r.id })),
      );
      del.mockImplementation(async (args: { where: { id: { in: string[] } } }) => {
        const doomed = new Set(visible(key).map((r) => r.id).filter((id) => args.where.id.in.includes(id)));
        tables[key] = tables[key].filter((r) => !doomed.has(r.id));
        return { count: doomed.size };
      });
    };
    wire('ai', aiLogFindManyMock, aiLogDeleteManyMock);
    wire('bitrix', bitrixFindManyMock, bitrixDeleteManyMock);
    wire('crm', crmFindManyMock, crmDeleteManyMock);
    organizationFindManyMock.mockResolvedValue([{ id: 'org-A' }, { id: 'org-B' }]);
    return { tables, callsWithoutTenant };
  }

  it('purga só o tenant A quando organizationId=org-A e não toca nas linhas do tenant B', async () => {
    const { tables, callsWithoutTenant } = installRlsFakeDb();

    const result = await executeRetentionPurge({
      organizationId: 'org-A',
      now: NOW,
      sleepBetweenBatchesMs: 0,
      policy: { aiLogDays: 1, syncLogDays: 1 },
    });

    expect(result.failures).toEqual([]);
    expect(result.deletedAILogs).toBe(2);
    expect(result.deletedBitrixSyncLogs).toBe(1);
    expect(result.deletedExternalCrmSyncLogs).toBe(1);
    expect(tables.ai).toEqual([{ id: 'ai-B1', organizationId: 'org-B' }]);
    expect(tables.bitrix).toEqual([{ id: 'bx-B1', organizationId: 'org-B' }]);
    expect(tables.crm).toEqual([{ id: 'crm-B1', organizationId: 'org-B' }]);
    expect(callsWithoutTenant).toEqual([]);
    expect(organizationFindManyMock).not.toHaveBeenCalled();
  });

  it('sem organizationId, purga cada organização sob o próprio tenant (RLS não esconde as linhas)', async () => {
    const { tables, callsWithoutTenant } = installRlsFakeDb();

    const result = await executeRetentionPurge({
      now: NOW,
      sleepBetweenBatchesMs: 0,
      policy: { aiLogDays: 1, syncLogDays: 1 },
    });

    expect(result.failures).toEqual([]);
    expect(result.deletedAILogs).toBe(3);
    expect(result.deletedBitrixSyncLogs).toBe(2);
    expect(result.deletedExternalCrmSyncLogs).toBe(2);
    expect(tables.ai).toEqual([]);
    expect(tables.bitrix).toEqual([]);
    expect(tables.crm).toEqual([]);
    expect(callsWithoutTenant).toEqual([]);
  });

  it('lista as organizações sob bypassRls e só então muda para o contexto de cada tenant', async () => {
    installRlsFakeDb();
    const seenOnList: Array<Record<string, unknown> | undefined> = [];
    organizationFindManyMock.mockImplementation(async () => {
      seenOnList.push(requestContext.getStore() as Record<string, unknown> | undefined);
      return [{ id: 'org-A' }];
    });

    await executeRetentionPurge({ now: NOW, sleepBetweenBatchesMs: 0 });

    expect(seenOnList).toHaveLength(1);
    expect(seenOnList[0]?.bypassRls).toBe(true);
    expect(seenOnList[0]?.tenantId).toBeUndefined();
  });

  it('envia ao banco o corte da política padrão (90d AILog, 60d logs de sync)', async () => {
    installRlsFakeDb();
    const result = await executeRetentionPurge({
      organizationId: 'org-A',
      now: NOW,
      sleepBetweenBatchesMs: 0,
    });
    // O fake ignora `createdAt`; o contrato verificado aqui é o corte enviado ao banco.
    expect(result.cutoffDates.aiLog.toISOString()).toBe('2026-09-02T00:00:00.000Z');
    expect(result.cutoffDates.syncLog.toISOString()).toBe('2026-10-02T00:00:00.000Z');
    expect(aiLogFindManyMock.mock.calls[0][0].where.createdAt.lt.toISOString()).toBe(
      '2026-09-02T00:00:00.000Z',
    );
    expect(bitrixFindManyMock.mock.calls[0][0].where.createdAt.lt.toISOString()).toBe(
      '2026-10-02T00:00:00.000Z',
    );
  });

  it('fail-closed: política inválida rejeita antes de qualquer consulta ou DELETE', async () => {
    for (const policy of [{ aiLogDays: 0 }, { syncLogDays: -1 }, { aiLogDays: Number.NaN }]) {
      await expect(executeRetentionPurge({ policy })).rejects.toThrow('Política inválida');
    }
    expect(organizationFindManyMock).not.toHaveBeenCalled();
    expect(aiLogDeleteManyMock).not.toHaveBeenCalled();
    expect(bitrixDeleteManyMock).not.toHaveBeenCalled();
    expect(crmDeleteManyMock).not.toHaveBeenCalled();
  });

  it('dry-run conta elegíveis por tabela e não apaga nada', async () => {
    const result = await executeRetentionPurge({ dryRun: true, sleepBetweenBatchesMs: 0 });
    expect(result.dryRun).toBe(true);
    expect(result.eligible).toEqual({ aiLogs: 7, bitrixSyncLogs: 5, externalCrmSyncLogs: 3 });
    expect(result.deletedAILogs).toBe(0);
    expect(aiLogDeleteManyMock).not.toHaveBeenCalled();
    expect(bitrixDeleteManyMock).not.toHaveBeenCalled();
    expect(crmDeleteManyMock).not.toHaveBeenCalled();
  });
});

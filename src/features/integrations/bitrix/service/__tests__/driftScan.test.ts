import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bitrixSyncDriftDetectedTotal } from '../driftMonitor.js';
import { bitrixSyncFailuresTotal } from '../metrics.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const prismaMock = {
  organization: { findMany: vi.fn() },
  bitrixConnection: { findMany: vi.fn() },
  lead: { findMany: vi.fn() },
  bitrixSyncLog: { create: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

const callBitrixMock = vi.fn();
const getStatusLabelsMock = vi.fn();
vi.mock('../client.js', () => ({
  callBitrix: (...args: unknown[]) => callBitrixMock(...args),
  getStatusLabels: (...args: unknown[]) => getStatusLabelsMock(...args),
}));

const getDealStagesMock = vi.fn();
vi.mock('../deals.js', () => ({
  getDealStages: (...args: unknown[]) => getDealStagesMock(...args),
}));

const CONNECTION = { id: 'conn-1', webhookUrl: 'https://portal.bitrix24.com/rest/1/token/' };

function mockLeadPage(records: unknown[], next?: number) {
  return { result: records, ...(next !== undefined ? { next } : {}) };
}

function mockDealPage(records: unknown[], next?: number) {
  return { result: records, ...(next !== undefined ? { next } : {}) };
}

beforeEach(() => {
  vi.clearAllMocks();
  bitrixSyncDriftDetectedTotal.reset();
  bitrixSyncFailuresTotal.reset();
  prismaMock.bitrixSyncLog.create.mockResolvedValue({});
  prismaMock.organization.findMany.mockResolvedValue([{ id: 'org-1' }]);
  prismaMock.bitrixConnection.findMany.mockResolvedValue([CONNECTION]);
  prismaMock.lead.findMany.mockResolvedValue([]);
  getStatusLabelsMock.mockResolvedValue(
    new Map([
      ['NEW', 'Novo'],
      ['WON', 'Ganho'],
    ]),
  );
  getDealStagesMock.mockResolvedValue([{ id: 'C1:NEW', name: 'Novo' }]);
});

describe('runBitrixDriftScan — scan periódico de drift Bitrix ↔ banco local', () => {
  it('organização sem conexão Bitrix não gera scan nem log', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([]);
    const { runBitrixDriftScan } = await import('../driftScan.js');

    const result = await runBitrixDriftScan();

    expect(result.organizationsProcessed).toBe(0);
    expect(callBitrixMock).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).not.toHaveBeenCalled();
  });

  it('registros alinhados geram relatório limpo (BitrixSyncLog success sem errorMessage)', async () => {
    callBitrixMock.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.list') {
        return Promise.resolve(
          mockLeadPage([
            { ID: '101', STATUS_ID: 'NEW', TITLE: 'Clínica Alfa' },
            { ID: '102', STATUS_ID: 'WON', TITLE: 'Clínica Beta' },
          ]),
        );
      }
      if (method === 'crm.deal.list') return Promise.resolve(mockDealPage([]));
      return Promise.reject(new Error(`unexpected method ${method}`));
    });
    prismaMock.lead.findMany.mockImplementation((args: { where: Record<string, unknown> }) => {
      if ('bitrixLeadId' in args.where) {
        return Promise.resolve([
          {
            id: 'local-101',
            bitrixLeadId: '101',
            bitrixDealId: null,
            bitrixStageLabel: 'Novo', // nome gravado pela importação manual → normalizado p/ 'NEW'
            title: null,
            amount: null,
            company: { tradeName: 'Clínica Alfa', legalName: null },
          },
          {
            id: 'local-102',
            bitrixLeadId: '102',
            bitrixDealId: null,
            bitrixStageLabel: 'WON', // id cru gravado pelo webhook → já canônico
            title: null,
            amount: null,
            company: { tradeName: 'Clínica Beta', legalName: null },
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const { runBitrixDriftScan } = await import('../driftScan.js');
    const result = await runBitrixDriftScan();

    expect(result.driftedRecords).toBe(0);
    expect(result.scansFailed).toBe(0);
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: 'org-1',
          connectionId: 'conn-1',
          entityType: 'lead',
          status: 'success',
          errorMessage: null,
        }),
      }),
    );
  });

  it('divergência gera registro de drift em BitrixSyncLog e incrementa a métrica por tenant', async () => {
    callBitrixMock.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.list') {
        return Promise.resolve(
          mockLeadPage([
            { ID: '101', STATUS_ID: 'NEW', TITLE: 'Clínica Alfa' },
            { ID: '103', STATUS_ID: 'NEW', TITLE: 'Só no Bitrix' },
          ]),
        );
      }
      if (method === 'crm.deal.list') return Promise.resolve(mockDealPage([]));
      return Promise.reject(new Error(`unexpected method ${method}`));
    });
    prismaMock.lead.findMany.mockImplementation((args: { where: Record<string, unknown> }) => {
      if ('bitrixLeadId' in args.where) {
        return Promise.resolve([
          {
            id: 'local-101',
            bitrixLeadId: '101',
            bitrixDealId: null,
            bitrixStageLabel: 'IN_PROCESS', // diverge do STATUS_ID=NEW remoto
            title: null,
            amount: null,
            company: { tradeName: 'Clínica Alfa', legalName: null },
          },
          {
            id: 'local-104',
            bitrixLeadId: '104',
            bitrixDealId: null,
            bitrixStageLabel: 'NEW',
            title: null,
            amount: null,
            company: { tradeName: 'Órfão Local', legalName: null },
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const { runBitrixDriftScan } = await import('../driftScan.js');
    const result = await runBitrixDriftScan();

    // 101: stage diverge (IN_PROCESS ≠ NEW) + 103 missing-local + 104 missing-remote = 3
    expect(result.driftedRecords).toBe(3);
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entityType: 'lead',
          status: 'success',
          errorMessage: expect.stringContaining('Drift detectado: 3'),
        }),
      }),
    );

    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'lead', reason: 'missing-local' },
          value: 1,
        }),
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'lead', reason: 'missing-remote' },
          value: 1,
        }),
      ]),
    );
  });

  it('deal divergente em valor/opportunity gera drift; título não é comparado para deal', async () => {
    callBitrixMock.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.list') return Promise.resolve(mockLeadPage([]));
      if (method === 'crm.deal.list') {
        return Promise.resolve(
          mockDealPage([{ ID: 'D1', CATEGORY_ID: '1', STAGE_ID: 'C1:NEW', OPPORTUNITY: '5000' }]),
        );
      }
      return Promise.reject(new Error(`unexpected method ${method}`));
    });
    getDealStagesMock.mockResolvedValue([{ id: 'C1:NEW', name: 'Novo' }]);
    prismaMock.lead.findMany.mockImplementation((args: { where: Record<string, unknown> }) => {
      if ('bitrixDealId' in args.where) {
        return Promise.resolve([
          {
            id: 'local-d1',
            bitrixLeadId: null,
            bitrixDealId: 'D1',
            bitrixStageLabel: 'Novo',
            title: null,
            amount: 3000, // diverge do OPPORTUNITY=5000 remoto
            company: { tradeName: 'Empresa X', legalName: null },
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const { runBitrixDriftScan } = await import('../driftScan.js');
    const result = await runBitrixDriftScan();

    expect(result.driftedRecords).toBe(1);
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entityType: 'deal',
          status: 'success',
          errorMessage: expect.stringContaining('Drift detectado: 1'),
        }),
      }),
    );
  });

  it('falha na chamada ao Bitrix vira BitrixSyncLog failed + bitrix_sync_failures_total, sem derrubar as demais entidades', async () => {
    callBitrixMock.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.list') return Promise.reject(new Error('portal fora do ar'));
      if (method === 'crm.deal.list') return Promise.resolve(mockDealPage([]));
      return Promise.reject(new Error(`unexpected method ${method}`));
    });

    const { runBitrixDriftScan } = await import('../driftScan.js');
    const result = await runBitrixDriftScan();

    expect(result.scansFailed).toBe(1);
    expect(result.entityScans).toBe(2);
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entityType: 'lead',
          status: 'failed',
          errorMessage: expect.stringContaining('portal fora do ar'),
        }),
      }),
    );
    // deal continuou e gravou seu próprio relatório mesmo com lead falhando
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ entityType: 'deal', status: 'success' }),
      }),
    );

    const metric = await bitrixSyncFailuresTotal.get();
    const point = metric.values.find(
      (v) => v.labels.tenant === 'org-1' && v.labels.entity === 'lead',
    );
    expect(point?.value).toBe(1);
  });

  it('teto de páginas (scan parcial): órfão local não vira missing-remote nem drift', async () => {
    // 20 páginas (teto) sempre com `next` → pagesExhausted=false; cada página traz
    // 1 lead distinto, todos espelhados localmente, mais 1 órfão que pode estar
    // numa página não lida.
    callBitrixMock.mockImplementation(
      (_url: string, method: string, params: { start?: number }) => {
        if (method === 'crm.lead.list') {
          const start = params.start ?? 0;
          return Promise.resolve(
            mockLeadPage(
              [{ ID: String(1000 + start), STATUS_ID: 'NEW', TITLE: `Lead ${start}` }],
              start + 1,
            ),
          );
        }
        if (method === 'crm.deal.list') return Promise.resolve(mockDealPage([]));
        return Promise.reject(new Error(`unexpected method ${method}`));
      },
    );
    prismaMock.lead.findMany.mockImplementation((args: { where: Record<string, unknown> }) => {
      if ('bitrixLeadId' in args.where) {
        const mirrored = Array.from({ length: 20 }, (_, i) => ({
          id: `local-${1000 + i}`,
          bitrixLeadId: String(1000 + i),
          bitrixDealId: null,
          bitrixStageLabel: 'NEW',
          title: null,
          amount: null,
          company: { tradeName: `Lead ${i}`, legalName: null },
        }));
        return Promise.resolve([
          ...mirrored,
          {
            id: 'local-orfao',
            bitrixLeadId: '9999',
            bitrixDealId: null,
            bitrixStageLabel: 'NEW',
            title: null,
            amount: null,
            company: { tradeName: 'Órfão Local', legalName: null },
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const { runBitrixDriftScan } = await import('../driftScan.js');
    const result = await runBitrixDriftScan();

    expect(result.driftedRecords).toBe(0);
    expect(result.scansFailed).toBe(0);
    const leadLog = prismaMock.bitrixSyncLog.create.mock.calls
      .map((c) => c[0].data)
      .find((d) => d.entityType === 'lead');
    expect(leadLog.errorMessage).toContain('Teto de páginas');
    expect(leadLog.errorMessage).not.toContain('Drift detectado');

    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual([]);
  it('cursor que não avança encerra como incompleto e restringe o lado local aos IDs escaneados', async () => {
    callBitrixMock.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.list') {
        // next=0 com start=0: cursor travado — sem a guarda releria a página até o teto.
        return Promise.resolve(mockLeadPage([{ ID: '101', STATUS_ID: 'NEW', TITLE: 'Alfa' }], 0));
      return Promise.resolve(mockDealPage([]));
    const leadCalls = callBitrixMock.mock.calls.filter((c) => c[1] === 'crm.lead.list');
    expect(leadCalls).toHaveLength(1);
    // Scan incompleto: locais buscados só entre os IDs remotos escaneados (sem drift falso).
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ bitrixLeadId: { in: ['101'] } }),
      }),
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entityType: 'lead',
          errorMessage: expect.stringContaining('scan pode estar incompleto'),
        }),
      }),
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-QUERY-7-20261215 (Cora 16): heatmap de ligações agregado no banco (máx. 168 linhas),
// sem carregar o histórico inteiro de atividades da organização.

const {
  queryRawMock,
  activityFindManyMock,
  companyCountMock,
  contactCountMock,
  activityCountMock,
  leadGroupByMock,
  leadAggregateMock,
} = vi.hoisted(() => ({
  queryRawMock: vi.fn(),
  activityFindManyMock: vi.fn(),
  companyCountMock: vi.fn(),
  contactCountMock: vi.fn(),
  activityCountMock: vi.fn(),
  leadGroupByMock: vi.fn(),
  leadAggregateMock: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    company: { count: (...args: unknown[]) => companyCountMock(...args) },
    contact: { count: (...args: unknown[]) => contactCountMock(...args) },
    activity: {
      findMany: (...args: unknown[]) => activityFindManyMock(...args),
      count: (...args: unknown[]) => activityCountMock(...args),
    },
    lead: {
      groupBy: (...args: unknown[]) => leadGroupByMock(...args),
      aggregate: (...args: unknown[]) => leadAggregateMock(...args),
    },
  },
  runInTransaction: (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ $queryRaw: (...args: unknown[]) => queryRawMock(...args) }),
}));

vi.mock('../../../lib/queue/redis.js', () => ({ connection: null }));

import { analyticsService } from '../analytics.service.js';

describe('callHeatmap — agregação SQL (FIX-QUERY-7-20261215)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('agrega no banco com tenant/soft-delete/enum corretos e não usa findMany', async () => {
    queryRawMock.mockResolvedValue([
      { dayOfWeek: 1, hour: 9, count: 12 },
      { dayOfWeek: 5, hour: 17, count: 3 },
    ]);

    const result = await (analyticsService as any).callHeatmap('org-1', {
      organizationId: 'org-1',
      deletedAt: null,
    });

    expect(result).toEqual([
      { dayOfWeek: 1, hour: 9, count: 12 },
      { dayOfWeek: 5, hour: 17, count: 3 },
    ]);
    expect(activityFindManyMock).not.toHaveBeenCalled();
    const [strings, orgParam] = queryRawMock.mock.calls[0];
    const sql = (strings as string[]).join('?');
    expect(orgParam).toBe('org-1');
    expect(sql).toContain('"deletedAt" IS NULL');
    expect(sql).toContain("'Ligação'::\"ActivityType\"");
    expect(sql).toContain("INTERVAL '3 hours'");
    expect(sql).toContain('GROUP BY 1, 2');
  });

  it('sem ligações: lista vazia', async () => {
    queryRawMock.mockResolvedValue([]);

    const result = await (analyticsService as any).callHeatmap('org-1', {
      organizationId: 'org-1',
      deletedAt: null,
    });

    expect(result).toEqual([]);
  });
});

describe('monthly — agregação SQL por mês (FIX-QUERY-8-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bucketiza criados/ganhos/perdidos sem carregar leads da janela', async () => {
    queryRawMock
      .mockResolvedValueOnce([
        { month: '2026-11', count: 4 },
        { month: '2026-12', count: 7 },
      ])
      .mockResolvedValueOnce([{ month: '2026-12', won: 2, lost: 1 }]);

    const result = await analyticsService.monthly(
      'org-1',
      3,
      new Date('2026-12-16T12:00:00.000Z'),
    );

    expect(result).toEqual([
      { month: '2026-10', created: 0, won: 0, lost: 0 },
      { month: '2026-11', created: 4, won: 0, lost: 0 },
      { month: '2026-12', created: 7, won: 2, lost: 1 },
    ]);
    expect(queryRawMock).toHaveBeenCalledTimes(2);
    const closedSql = (queryRawMock.mock.calls[1][0] as string[]).join('?');
    expect(closedSql).toContain(`'Negócios Ganhos'::"LeadStatus"`);
    expect(closedSql).toContain(`'Lead Desqualificado'::"LeadStatus"`);
    expect(closedSql).toContain("INTERVAL '3 hours'");
  });
});

describe('overview — consultas consolidadas (FIX-QUERY-9-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deriva total/abertos/ganhos/mês de 2 groupBy + 1 aggregate', async () => {
    companyCountMock.mockResolvedValue(5);
    contactCountMock.mockResolvedValue(9);
    activityCountMock
      .mockResolvedValueOnce(20)
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(2);
    leadGroupByMock
      .mockResolvedValueOnce([
        { status: 'Lead_Recebido', _count: { _all: 10 } },
        { status: 'Negocios_Ganhos', _count: { _all: 4 } },
        { status: 'Negocios_Perdidos', _count: { _all: 3 } },
        { status: 'Lead_Desqualificado', _count: { _all: 3 } },
      ])
      .mockResolvedValueOnce([
        { status: 'Negocios_Ganhos', _count: { _all: 1 } },
        { status: 'Negocios_Perdidos', _count: { _all: 2 } },
      ]);
    leadAggregateMock.mockResolvedValue({
      _avg: { score: 55 },
      _sum: { amount: 1200 },
      _count: { amount: 3 },
    });

    const result = await analyticsService.overview('org-1', new Date('2026-12-16T12:00:00Z'));

    expect(result).toEqual({
      totalCompanies: 5,
      totalContacts: 9,
      totalLeads: 10,
      totalActivities: 20,
      pendingActivities: 6,
      overdueActivities: 2,
      closedThisMonth: 1,
      lostThisMonth: 2,
      conversionRate: 20,
      averageScore: 55,
      pipelineValue: 1200,
    });
    expect(leadGroupByMock).toHaveBeenCalledTimes(2);
    expect(leadAggregateMock).toHaveBeenCalledTimes(1);
  });
});

describe('performanceReport — 1 agregação SQL (FIX-QUERY-10-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('total e qualificados por owner numa consulta, ordenado por qualificados', async () => {
    queryRawMock.mockResolvedValue([
      { owner: 'Ana', assigned: 10, qualified: 4 },
      { owner: null, assigned: 3, qualified: 3 },
      { owner: 'SDR IA', assigned: 8, qualified: 8 },
    ]);

    const result = await (analyticsService as any).performanceReport('org-1', {
      organizationId: 'org-1',
      deletedAt: null,
    });

    expect(result).toEqual([
      { agent: 'SDR IA', isAi: true, leadsAssigned: 8, leadsQualified: 8, conversionRate: 100 },
      { agent: 'Ana', isAi: false, leadsAssigned: 10, leadsQualified: 4, conversionRate: 40 },
      { agent: 'Sem Dono', isAi: false, leadsAssigned: 3, leadsQualified: 3, conversionRate: 100 },
    ]);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(leadGroupByMock).not.toHaveBeenCalled();
    const sql = (queryRawMock.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('COUNT(*) FILTER');
    expect(sql).toContain(`'Cadência Iniciada'::"LeadStatus"`);
  });
});

describe('ownerDistribution — 1 agregação SQL (FIX-QUERY-11-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('total e ganhos por owner numa consulta, top ordenado por total', async () => {
    queryRawMock.mockResolvedValue([
      { owner: 'Ana', count: 5, won: 1 },
      { owner: null, count: 9, won: 2 },
      { owner: 'Beto', count: 7, won: 7 },
    ]);

    const result = await (analyticsService as any).ownerDistribution('org-1');

    expect(result).toEqual([
      { label: 'Sem responsável', count: 9, won: 2 },
      { label: 'Beto', count: 7, won: 7 },
      { label: 'Ana', count: 5, won: 1 },
    ]);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const sql = (queryRawMock.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('COUNT(*) FILTER');
    expect(sql).toContain(`'Negócios Ganhos'::"LeadStatus"`);
  });
});

describe('activityDistributions — UNION ALL (FIX-QUERY-12-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tipo e status numa consulta, ordenados por contagem', async () => {
    queryRawMock.mockResolvedValue([
      { dimension: 'type', label: 'WhatsApp', count: 3 },
      { dimension: 'type', label: 'Ligação', count: 7 },
      { dimension: 'status', label: 'Pendente', count: 6 },
      { dimension: 'status', label: 'Concluída', count: 4 },
    ]);

    const result = await (analyticsService as any).activityDistributions('org-1');

    expect(result).toEqual({
      byType: [
        { label: 'Ligação', count: 7 },
        { label: 'WhatsApp', count: 3 },
      ],
      byStatus: [
        { label: 'Pendente', count: 6 },
        { label: 'Concluída', count: 4 },
      ],
    });
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const sql = (queryRawMock.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('UNION ALL');
  });
});

describe('leadDistributions — UNION ALL (FIX-QUERY-13-20261216)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('temperatura, origem e motivos numa consulta, com fallbacks', async () => {
    queryRawMock.mockResolvedValue([
      { dimension: 'temperature', label: 'Quente', count: 4 },
      { dimension: 'temperature', label: null, count: 6 },
      { dimension: 'source', label: 'Apollo', count: 7 },
      { dimension: 'source', label: '', count: 3 },
      { dimension: 'lossReason', label: 'Preço', count: 2 },
      { dimension: 'lossReason', label: null, count: 5 },
    ]);

    const result = await (analyticsService as any).leadDistributions('org-1');

    expect(result).toEqual({
      byTemperature: [
        { label: 'Sem temperatura', count: 6 },
        { label: 'Quente', count: 4 },
      ],
      bySource: [
        { label: 'Apollo', count: 7 },
        { label: 'Origem não informada', count: 3 },
      ],
      lostReasons: [
        { label: 'Sem motivo registrado', count: 5 },
        { label: 'Preço', count: 2 },
      ],
    });
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const sql = (queryRawMock.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain(`'Piloto Birthub 360 Profile - Cancelado'::"LeadStatus"`);
    expect(sql).toContain(`'Piloto Logístico - Cancelado'::"LeadStatus"`);
  });
});

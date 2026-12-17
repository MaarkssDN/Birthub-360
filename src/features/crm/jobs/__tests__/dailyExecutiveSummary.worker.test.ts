import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-QUERY-INDICES-5-20261215 (Cora 16): o resumo executivo diário não carrega mais todos
// os leads do dia para contar em memória — groupBy status no banco + amostra take 50 estável.

const {
  orgFindManyMock,
  leadGroupByMock,
  leadFindManyMock,
  reportCreateMock,
  modelInvokeMock,
} = vi.hoisted(() => ({
  orgFindManyMock: vi.fn(),
  leadGroupByMock: vi.fn(),
  leadFindManyMock: vi.fn(),
  reportCreateMock: vi.fn(),
  modelInvokeMock: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...args: unknown[]) => orgFindManyMock(...args) },
    lead: {
      groupBy: (...args: unknown[]) => leadGroupByMock(...args),
      findMany: (...args: unknown[]) => leadFindManyMock(...args),
    },
    report: { create: (...args: unknown[]) => reportCreateMock(...args) },
  },
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke: (...args: unknown[]) => modelInvokeMock(...args) }),
}));

vi.mock('../../../../lib/queue/redis.js', () => ({ connection: {}, queuesEnabled: false }));
vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
}));
vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(),
  recordDeadLetter: vi.fn(),
}));

import { runDailyExecutiveSummaryJob } from '../dailyExecutiveSummary.worker.js';

describe('runDailyExecutiveSummaryJob — agregação no banco (FIX-QUERY-INDICES-5-20261215)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    orgFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
    modelInvokeMock.mockResolvedValue({ content: 'Resumo do dia.' });
    reportCreateMock.mockResolvedValue({});
  });

  it('conta por status via groupBy e amostra só 50, sem carregar todos os leads', async () => {
    leadGroupByMock.mockResolvedValue([
      { status: 'Convertido_em_Oportunidade', _count: { _all: 3 } },
      { status: 'Lead_Desqualificado', _count: { _all: 2 } },
      { status: 'Lead_Recebido', _count: { _all: 10 } },
      { status: 'Qualificacao_SDR', _count: { _all: 5 } },
    ]);
    leadFindManyMock.mockResolvedValue([{ status: 'Lead_Recebido', score: 80 }]);

    const results = await runDailyExecutiveSummaryJob();

    expect(results).toEqual([{ organizationId: 'org-1', summary: 'Resumo do dia.' }]);
    expect(leadGroupByMock).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        where: expect.objectContaining({ organizationId: 'org-1', deletedAt: null }),
        _count: { _all: true },
      }),
    );
    expect(leadFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { status: true, score: true },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    );
    expect(reportCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metrics: { totalLeadsAtualizados: 20, ganhos: 3, perdidos: 2, novos: 10 },
        }),
      }),
    );
  });

  it('sem movimentação: não chama IA nem grava relatório', async () => {
    leadGroupByMock.mockResolvedValue([]);
    leadFindManyMock.mockResolvedValue([]);

    const results = await runDailyExecutiveSummaryJob();

    expect(results).toEqual([{ organizationId: 'org-1', summary: 'Sem movimentações.' }]);
    expect(modelInvokeMock).not.toHaveBeenCalled();
    expect(reportCreateMock).not.toHaveBeenCalled();
  });
});

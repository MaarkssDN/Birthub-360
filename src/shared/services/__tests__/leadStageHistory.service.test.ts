import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-DEALS-2-20261215 — LeadStageHistory sob concorrência/tenant:
 * fechar+abrir dentro de transação com advisory lock por (org, lead), idempotente
 * no retry da mesma etapa e sem histórico órfão para lead de outro tenant.
 */

const txMock = {
  $executeRaw: vi.fn(),
  lead: { findFirst: vi.fn() },
  leadStageHistory: {
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
  },
};
const runInTransactionMock = vi.fn(async (fn: (tx: typeof txMock) => Promise<unknown>) =>
  fn(txMock),
);

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {},
  runInTransaction: runInTransactionMock,
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const { recordStageTransition, leadStageHistoryLockKey } = await import(
  '../leadStageHistory.service.js'
);

const ORG = 'org-1';
const LEAD_ID = 'lead-1';
const STAGE = {
  id: 'stage-2',
  name: 'Proposta Enviada',
  probability: 45,
  isWon: false,
  isLost: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  runInTransactionMock.mockImplementation(async (fn: (tx: typeof txMock) => Promise<unknown>) =>
    fn(txMock),
  );
  txMock.lead.findFirst.mockResolvedValue({ id: LEAD_ID });
  txMock.leadStageHistory.findFirst.mockResolvedValue(null);
});

describe('recordStageTransition', () => {
  it('fecha a entrada aberta e abre a nova dentro da transação, com lock por org+lead', async () => {
    txMock.leadStageHistory.findFirst.mockResolvedValue({
      stageId: 'stage-1',
      pipelineId: 'pipe-deal',
    });
    const now = new Date('2026-12-15T23:00:00Z');
    await recordStageTransition(ORG, LEAD_ID, STAGE, 'pipe-deal', now);

    expect(runInTransactionMock).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: ORG,
    });
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
    expect(txMock.leadStageHistory.updateMany).toHaveBeenCalledWith({
      where: { organizationId: ORG, leadId: LEAD_ID, exitedAt: null },
      data: { exitedAt: now },
    });
    expect(txMock.leadStageHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORG,
        leadId: LEAD_ID,
        pipelineId: 'pipe-deal',
        stageId: 'stage-2',
        enteredAt: now,
      }),
    });
  });

  it('retry da mesma etapa é idempotente: não fecha nem reabre', async () => {
    txMock.leadStageHistory.findFirst.mockResolvedValue({
      stageId: 'stage-2',
      pipelineId: 'pipe-deal',
    });
    await recordStageTransition(ORG, LEAD_ID, STAGE, 'pipe-deal');
    expect(txMock.leadStageHistory.updateMany).not.toHaveBeenCalled();
    expect(txMock.leadStageHistory.create).not.toHaveBeenCalled();
  });

  it('lead de outro tenant/inexistente não gera histórico órfão', async () => {
    txMock.lead.findFirst.mockResolvedValue(null);
    await recordStageTransition(ORG, 'lead-de-outra-org', STAGE, 'pipe-deal');
    expect(txMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-de-outra-org', organizationId: ORG },
      select: { id: true },
    });
    expect(txMock.leadStageHistory.updateMany).not.toHaveBeenCalled();
    expect(txMock.leadStageHistory.create).not.toHaveBeenCalled();
  });

  it('stage null só fecha a entrada aberta', async () => {
    txMock.leadStageHistory.findFirst.mockResolvedValue({
      stageId: 'stage-1',
      pipelineId: 'pipe-deal',
    });
    await recordStageTransition(ORG, LEAD_ID, null, null);
    expect(txMock.leadStageHistory.updateMany).toHaveBeenCalledTimes(1);
    expect(txMock.leadStageHistory.create).not.toHaveBeenCalled();
  });

  it('falha de histórico não propaga para o caller', async () => {
    runInTransactionMock.mockRejectedValue(new Error('banco indisponível'));
    await expect(recordStageTransition(ORG, LEAD_ID, STAGE, 'pipe-deal')).resolves.toBeUndefined();
  });

  it('chave do lock é estável por org+lead e difere entre tenants', () => {
    expect(leadStageHistoryLockKey(ORG, LEAD_ID)).toBe(leadStageHistoryLockKey(ORG, LEAD_ID));
    expect(leadStageHistoryLockKey(ORG, LEAD_ID)).not.toBe(
      leadStageHistoryLockKey('org-2', LEAD_ID),
    );
    expect(leadStageHistoryLockKey(ORG, LEAD_ID)).not.toBe(leadStageHistoryLockKey(ORG, 'lead-2'));
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assignLeadRoundRobin } from '../leadAssignment.service.js';
import { selectTenantRoundRobinDeterministic } from '../../domain/leadRouting.js';

const { prismaMock, redisIncrMock, recordLeadFieldChangesMock, loggerMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findMany: vi.fn() },
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
  },
  redisIncrMock: vi.fn(),
  recordLeadFieldChangesMock: vi.fn().mockResolvedValue(undefined),
  loggerMock: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../lib/queue/redis.js', () => ({
  connection: {
    incr: (...args: unknown[]) => redisIncrMock(...args),
  },
}));
vi.mock('../../../lib/logger.js', () => ({ logger: loggerMock }));
vi.mock('../leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChangesMock(...args),
}));

const closers = [
  { id: 'user-a', name: 'Closer A', createdAt: new Date('2026-01-01') },
  { id: 'user-b', name: 'Closer B', createdAt: new Date('2026-01-02') },
];

function expectedRep(organizationId: string, cursor: number): string {
  return selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates: closers.map((c) => ({ ...c, active: true, onVacation: false })),
    cursor,
    canonicalOrder: 'createdAt-id',
  }).assignedRepId;
}

describe('assignLeadRoundRobin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    prismaMock.user.findMany.mockResolvedValue(closers);
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
  });

  it('retorna null sem consumir cursor se não houver CLOSER na organização', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce([]);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBeNull();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'no_eligible_closer' }),
      expect.any(String),
    );
  });

  it('não atribui lead de outra organização (ou inexistente/deletado)', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce(null);

    const result = await assignLeadRoundRobin('org-1', 'lead-de-outra-org');

    expect(result).toBeNull();
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-de-outra-org', organizationId: 'org-1', deletedAt: null },
      select: { owner: true },
    });
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  });

  it('lead que já tem dono é no-op idempotente e devolve o dono atual', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('atribui pelo seletor determinístico com claim condicional e registra histórico', async () => {
    redisIncrMock.mockResolvedValueOnce(1); // cursor 0

    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    const expected = expectedRep('org-1', 0);

    expect(result).toBe(expected);
    expect(redisIncrMock).toHaveBeenCalledWith('roundrobin:org-1:cursor');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null, owner: null },
      data: { owner: expected },
    });
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: expected },
      { source: 'round_robin' },
    );
  });

  it('claim perdido não sobrescreve: devolve o dono vencedor sem auditar atribuição falsa', async () => {
    redisIncrMock.mockResolvedValueOnce(1);
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.lead.findFirst
      .mockResolvedValueOnce({ owner: null }) // leitura inicial
      .mockResolvedValueOnce({ owner: 'user-b' }); // após o claim perdido

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'claim_lost_already_owned' }),
      expect.any(String),
    );
  });

  it('erro do Redis propaga e nenhum owner é gravado', async () => {
    redisIncrMock.mockRejectedValueOnce(new Error('redis fora'));

    await expect(assignLeadRoundRobin('org-1', 'lead-1')).rejects.toThrow('redis fora');
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });
});

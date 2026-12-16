import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assignLeadRoundRobin } from '../leadAssignment.service.js';

const { prismaMock, redisIncrMock, recordLeadFieldChangesMock, loggerWarnMock } = vi.hoisted(
  () => ({
    prismaMock: {
      user: { findMany: vi.fn() },
      lead: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
    },
    redisIncrMock: vi.fn(),
    recordLeadFieldChangesMock: vi.fn().mockResolvedValue(undefined),
    loggerWarnMock: vi.fn(),
  }),
);

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../lib/queue/redis.js', () => ({
  connection: {
    incr: (...args: unknown[]) => redisIncrMock(...args),
  },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { warn: (...args: unknown[]) => loggerWarnMock(...args) },
}));
vi.mock('../leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChangesMock(...args),
}));

const closers = [
  { id: 'user-a', name: 'Closer A' },
  { id: 'user-b', name: 'Closer B' },
];

describe('assignLeadRoundRobin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
  });

  it('retorna null se não houver usuários CLOSER na organização', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce([]);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    expect(result).toBeNull();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('atribui ao CLOSER usando round-robin e registra alteração no histórico', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1); // 1 - 1 = 0 -> closers[0] = user-a

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-a');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: null },
      data: { owner: 'user-a' },
    });
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: 'user-a' },
      { source: 'round_robin' },
    );
  });

  it('B2-11: Redis fora do ar não impede a atribuição (fallback no Postgres)', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockRejectedValueOnce(new Error('Redis indisponível'));
    // 3 leads já atribuídos aos closers do tenant -> 3 % 2 = 1 -> user-b
    prismaMock.lead.count.mockResolvedValueOnce(3);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(prismaMock.lead.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', owner: { in: ['user-a', 'user-b'] } },
    });
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: 'user-b' },
      { source: 'round_robin' },
    );
  });

  it('B2-11: Redis pendurado estoura o timeout e cai para o fallback', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockReturnValueOnce(new Promise(() => {})); // nunca resolve
    prismaMock.lead.count.mockResolvedValueOnce(0);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-a');
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
  });

  it('idempotência: lead já com dono retorna o dono sem incrementar nem gravar histórico', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('tenant: lead inexistente neste tenant retorna null sem tocar em nada', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce(null);

    const result = await assignLeadRoundRobin('org-outra', 'lead-1');

    expect(result).toBeNull();
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-outra' },
      select: { owner: true },
    });
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  });

  it('corrida: updateMany sem linhas devolve o dono vigente sem duplicar histórico', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.lead.findFirst
      .mockReset()
      .mockResolvedValueOnce({ owner: null })
      .mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });
});

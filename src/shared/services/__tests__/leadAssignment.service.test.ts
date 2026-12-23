import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectTenantRoundRobinDeterministic } from '../../domain/leadRouting.js';
import { assignLeadRoundRobin } from '../leadAssignment.service.js';

const { prismaMock, redisIncrMock, recordLeadFieldChangesMock, loggerMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findMany: vi.fn() },
    lead: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  },
  redisIncrMock: vi.fn(),
  recordLeadFieldChangesMock: vi.fn().mockResolvedValue(undefined),
  loggerMock: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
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
vi.mock('../../../lib/logger.js', () => ({ logger: loggerMock }));
vi.mock('../../../lib/logger.js', () => ({
  logger: { warn: (...args: unknown[]) => loggerWarnMock(...args) },
}));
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

  { id: 'user-a', name: 'Closer A' },
  { id: 'user-b', name: 'Closer B' },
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
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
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
  it('atribui ao CLOSER usando round-robin e registra alteração no histórico', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1); // 1 - 1 = 0 -> closers[0] = user-a
    expect(result).toBe('user-a');
      where: { id: 'lead-1', organizationId: 'org-1', owner: null, deletedAt: null },
      data: { owner: 'user-a' },
    });
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: expected },
      { source: 'round_robin' },
    );
  });

  it('B2-11: Redis fora do ar não impede a atribuição (fallback no Postgres)', async () => {
    redisIncrMock.mockRejectedValueOnce(new Error('Redis indisponível'));
    prismaMock.lead.count.mockResolvedValueOnce(3);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    const expected = expectedRep('org-1', 3);

    expect(result).toBe(expected);
    expect(prismaMock.lead.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', owner: { in: ['user-a', 'user-b'] }, deletedAt: null },
    });
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    // 3 leads já atribuídos aos closers do tenant -> 3 % 2 = 1 -> user-b
    expect(result).toBe('user-b');
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: expected },
      { owner: 'user-b' },
      { source: 'round_robin' },
    );
  });

  it('B2-11: Redis pendurado estoura o timeout e cai para o fallback', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockReturnValueOnce(new Promise(() => {})); // nunca resolve
    prismaMock.lead.count.mockResolvedValueOnce(0);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe(expectedRep('org-1', 0));
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });

  it('claim perdido não sobrescreve: devolve o dono vencedor sem auditar atribuição falsa', async () => {
    expect(result).toBe('user-a');
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
  it('idempotência: lead já com dono retorna o dono sem incrementar nem gravar histórico', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: 'user-b' });
    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    expect(result).toBe('user-b');
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  it('tenant: lead inexistente neste tenant retorna null sem tocar em nada', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce(null);
    const result = await assignLeadRoundRobin('org-outra', 'lead-1');
    expect(result).toBeNull();
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-outra', deletedAt: null },
      select: { owner: true },
    });
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  it('corrida: updateMany sem linhas devolve o dono vigente sem duplicar histórico', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.lead.findFirst
      .mockReset()
      .mockResolvedValueOnce({ owner: null }) // leitura inicial
      .mockResolvedValueOnce({ owner: 'user-b' }); // após o claim perdido
      .mockResolvedValueOnce({ owner: null })
      .mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'claim_lost_already_owned' }),
      expect.any(String),
    );
  });

  it('ids vazios são erro observável, sem consultar banco nem Redis', async () => {
    await expect(assignLeadRoundRobin('', 'lead-1')).rejects.toThrow('obrigatórios');
    await expect(assignLeadRoundRobin('org-1', '  ')).rejects.toThrow('obrigatórios');
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(redisIncrMock).not.toHaveBeenCalled();
  });

  it('elegibilidade: exclui CLOSER bloqueado e ordena com desempate por id', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);

    await assignLeadRoundRobin('org-1', 'lead-1');

    const arg = prismaMock.user.findMany.mock.calls[0][0];
    expect(arg.where.organizationId).toBe('org-1');
    expect(arg.where.role).toBe('CLOSER');
    expect(arg.where.OR[0]).toEqual({ lockedUntil: null });
    expect(arg.where.OR[1].lockedUntil.lte).toBeInstanceOf(Date);
    expect(arg.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
  });

  it('elegibilidade: exclui CLOSER sem e-mail verificado (não consegue logar)', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);

    await assignLeadRoundRobin('org-1', 'lead-1');

    const arg = prismaMock.user.findMany.mock.calls[0][0];
    expect(arg.where.emailVerified).toBe(true);
  });

  it('falha do histórico não desfaz nem mascara a atribuição já persistida', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);
    recordLeadFieldChangesMock.mockRejectedValueOnce(new Error('history down'));

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe(expectedRep('org-1', 0));
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });

  it('busca de CLOSERs pede só campos necessários (sem trazer passwordHash)', async () => {
    expect(result).toBe('user-a');
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
  it('busca de CLOSERs pede só o id (sem trazer passwordHash)', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);

    await assignLeadRoundRobin('org-1', 'lead-1');

    expect(prismaMock.user.findMany.mock.calls[0][0].select).toEqual({
      id: true,
      createdAt: true,
    });
    expect(prismaMock.user.findMany.mock.calls[0][0].select).toEqual({ id: true });
  });

  it.each(['', '   '])(
    'owner %j (vazio de import) é sem dono e recebe atribuição',
    async (blank) => {
      prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: blank });
      redisIncrMock.mockResolvedValueOnce(1);

      const result = await assignLeadRoundRobin('org-1', 'lead-1');
      const expected = expectedRep('org-1', 0);

      expect(result).toBe(expected);
      expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
        where: { id: 'lead-1', organizationId: 'org-1', owner: blank, deletedAt: null },
        data: { owner: expected },
      prismaMock.user.findMany.mockResolvedValueOnce(closers);
      expect(result).toBe('user-a');
        data: { owner: 'user-a' },
      });
    },
  );

  it('ids com espaços de borda são normalizados antes de consultar e contar', async () => {
    redisIncrMock.mockResolvedValueOnce(1);

    const result = await assignLeadRoundRobin('  org-1  ', '  lead-1  ');
    const expected = expectedRep('org-1', 0);

    expect(result).toBe(expected);
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    expect(result).toBe('user-a');
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      select: { owner: true },
    });
    expect(redisIncrMock).toHaveBeenCalledWith('roundrobin:org-1:cursor');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: null, deletedAt: null },
      data: { owner: expected },
    expect(redisIncrMock).toHaveBeenCalledWith('roundrobin:org-1:last_assigned_index');
      data: { owner: 'user-a' },
    });
  });

  it('owner com espaços de borda é normalizado e persistido, sem rodízio', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: '  user-b  ' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: '  user-b  ', deletedAt: null },
      data: { owner: 'user-b' },
    });
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it('corrida na normalização: dono trocado no meio devolve o vigente, não o obsoleto', async () => {
    prismaMock.lead.findFirst
      .mockReset()
      .mockResolvedValueOnce({ owner: '  user-b  ' })
      .mockResolvedValueOnce({ owner: 'user-c' });
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-c');
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('corrida na atribuição: dono vigente com espaços volta sem espaços de borda', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(closers);
    redisIncrMock.mockResolvedValueOnce(1);
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.lead.findFirst
      .mockReset()
      .mockResolvedValueOnce({ owner: null })
      .mockResolvedValueOnce({ owner: '  user-b  ' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('owner já normalizado retorna sem escrita nem rodízio', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(redisIncrMock).not.toHaveBeenCalled();
  });

  it.each([0, -3, 1.5])(
    'contador Redis corrompido (%s) cai para o fallback Postgres, sem índice inventado',
    async (badCounter) => {
      redisIncrMock.mockResolvedValueOnce(badCounter);
      prismaMock.lead.count.mockResolvedValueOnce(1);

      const result = await assignLeadRoundRobin('org-1', 'lead-1');

      expect(result).toBe(expectedRep('org-1', 1));
      expect(loggerMock.warn).toHaveBeenCalledTimes(1);
      prismaMock.user.findMany.mockResolvedValueOnce(closers);
      prismaMock.lead.count.mockResolvedValueOnce(1); // fallback: 1 % 2 = user-b
      expect(result).toBe('user-b');
      expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    },
  );
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assignLeadRoundRobin } from '@/shared/services/leadAssignment.service.js';
import { selectTenantRoundRobinDeterministic } from '@/shared/domain/leadRouting.js';

const { prismaMock, redisIncrMock, recordLeadFieldChangesMock, loggerMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findMany: vi.fn() },
    organization: { findUnique: vi.fn() },
    lead: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  },
  redisIncrMock: vi.fn(),
  recordLeadFieldChangesMock: vi.fn().mockResolvedValue(undefined),
  loggerMock: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('@/lib/queue/redis.js', () => ({
  connection: {
    incr: (...args: unknown[]) => redisIncrMock(...args),
  },
}));
vi.mock('@/lib/logger.js', () => ({ logger: loggerMock }));
vi.mock('@/shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChangesMock(...args),
}));

const closers = [
  {
    id: 'user-a',
    name: 'Closer A',
    createdAt: new Date('2026-01-01'),
    lockedUntil: null,
    routingActive: true,
    performanceWeight: 1,
    vacationStartsAt: null,
    vacationEndsAt: null,
  },
  {
    id: 'user-b',
    name: 'Closer B',
    createdAt: new Date('2026-01-02'),
    lockedUntil: null,
    routingActive: true,
    performanceWeight: 1,
    vacationStartsAt: null,
    vacationEndsAt: null,
  },
];

function expectedRep(organizationId: string, cursor: number): string {
  return selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates: closers,
    cursor,
    canonicalOrder: 'createdAt-id',
  }).assignedRepId;
}

describe('assignLeadRoundRobin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    prismaMock.user.findMany.mockResolvedValue(closers);
    prismaMock.organization.findUnique.mockResolvedValue({
      routingHotScoreThreshold: 75,
      routingHotWeightThreshold: 3,
    });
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
      select: { owner: true, score: true },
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

  it('Redis caído não para a atribuição: fallback pela contagem do pool (R1 do G4)', async () => {
    redisIncrMock.mockRejectedValue(new Error('redis fora'));
    // Contagem avança a cada atribuição, como avançaria no banco real.
    let assigned = 0;
    prismaMock.lead.count.mockImplementation(async () => assigned);
    prismaMock.lead.updateMany.mockImplementation(async () => {
      assigned++;
      return { count: 1 };
    });

    const owners: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      owners.push(await assignLeadRoundRobin('org-1', `lead-${i}`));
    }

    // Rodízio continua equilibrado entre os 2 closers, sem parar nem travar num só.
    expect(owners).not.toContain(null);
    expect(owners.filter((o) => o === 'user-a')).toHaveLength(2);
    expect(owners.filter((o) => o === 'user-b')).toHaveLength(2);
    expect(prismaMock.lead.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', deletedAt: null, owner: { in: ['user-a', 'user-b'] } },
    });
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'redis_unavailable_fallback_cursor' }),
      expect.any(String),
    );
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ cursorSource: 'db_count_fallback' }),
      expect.any(String),
    );
  });

  it('Redis caído + claim perdido não duplica: devolve o dono vencedor', async () => {
    redisIncrMock.mockRejectedValueOnce(new Error('redis fora'));
    prismaMock.lead.count.mockResolvedValueOnce(0);
    prismaMock.lead.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.lead.findFirst
      .mockResolvedValueOnce({ owner: null })
      .mockResolvedValueOnce({ owner: 'user-b' });

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('closer com lockedUntil futuro fica fora do rodízio, motivo na trilha', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce([
      { ...closers[0], lockedUntil: new Date(Date.now() + 60_000) },
      closers[1],
    ]);
    redisIncrMock.mockResolvedValueOnce(1);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe('user-b');
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        eligibleRepIds: ['user-b'],
        excluded: [{ repId: 'user-a', reason: 'bloqueado' }],
      }),
      expect.any(String),
    );
  });

  it('todos os closers bloqueados: null sem consumir cursor', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce(
      closers.map((c) => ({ ...c, lockedUntil: new Date(Date.now() + 60_000) })),
    );

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBeNull();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'no_eligible_closer',
        excluded: [
          { repId: 'user-a', reason: 'bloqueado' },
          { repId: 'user-b', reason: 'bloqueado' },
        ],
      }),
      expect.any(String),
    );
  });

  it('B2-11: Redis cai no meio de atribuições concorrentes e volta — nenhum lead perdido ou duplicado', async () => {
    // Banco sintético com estado: claim condicional é atômico como no
    // updateMany real (checa e escreve sem await no meio).
    const owners = new Map<string, string | null>();
    const leadIds = Array.from({ length: 10 }, (_, i) => `lead-${i}`);
    for (const id of leadIds) owners.set(id, null);

    prismaMock.lead.findFirst.mockImplementation(async ({ where }: any) => ({
      owner: owners.get(where.id) ?? null,
    }));
    prismaMock.lead.count.mockImplementation(
      async () => [...owners.values()].filter((o) => o === 'user-a' || o === 'user-b').length,
    );
    prismaMock.lead.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (owners.get(where.id) !== null) return { count: 0 };
      owners.set(where.id, data.owner);
      return { count: 1 };
    });

    // Fase 1: Redis fora. 6 leads distintos + chamada duplicada do lead-0,
    // tudo concorrente. O fallback pode repetir cursor (viés temporário
    // documentado), mas nenhum lead pode ficar sem dono ou com dois donos.
    let redisDown = true;
    let redisCounter = 0;
    redisIncrMock.mockImplementation(async () => {
      if (redisDown) throw new Error('redis fora');
      return ++redisCounter;
    });

    const duringOutage = await Promise.all([
      ...leadIds.slice(0, 6).map((id) => assignLeadRoundRobin('org-1', id)),
      assignLeadRoundRobin('org-1', 'lead-0'), // duplicada concorrente
    ]);

    // Fase 2: Redis volta (cursor dele não avançou durante a queda) e o
    // rodízio segue atribuindo os leads restantes sem travar.
    redisDown = false;
    const afterRecovery = await Promise.all(
      leadIds.slice(6).map((id) => assignLeadRoundRobin('org-1', id)),
    );

    // Nenhum lead perdido: todos com dono válido do pool.
    for (const id of leadIds) {
      expect(['user-a', 'user-b']).toContain(owners.get(id));
    }
    // Nenhuma duplicação: a chamada duplicada devolve o dono vencedor do
    // lead-0, e o histórico registra exatamente uma atribuição por lead.
    expect(duringOutage[6]).toBe(owners.get('lead-0'));
    expect(duringOutage.slice(0, 6)).not.toContain(null);
    expect(afterRecovery).not.toContain(null);
    const historyLeadIds = recordLeadFieldChangesMock.mock.calls.map((c: any[]) => c[1]);
    expect(historyLeadIds.sort()).toEqual([...leadIds].sort());
    // Trilha consistente: queda observável no fallback e volta observável
    // no cursor do Redis, sem PII além de ids.
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ cursorSource: 'db_count_fallback' }),
      expect.any(String),
    );
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ cursorSource: 'redis' }),
      expect.any(String),
    );
  });

  it('Fatia 2: routingActive=false e férias excluem com motivo, sem hardcoded', async () => {
    prismaMock.user.findMany.mockResolvedValueOnce([
      { ...closers[0], routingActive: false },
      {
        ...closers[1],
        vacationStartsAt: new Date(Date.now() - 86_400_000),
        vacationEndsAt: new Date(Date.now() + 86_400_000),
      },
    ]);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBeNull();
    expect(redisIncrMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'no_eligible_closer',
        excluded: [
          { repId: 'user-a', reason: 'inativo' },
          { repId: 'user-b', reason: 'ferias' },
        ],
      }),
      expect.any(String),
    );
  });

  it('Fatia 2: lead quente (score do banco ≥ limiar da org) vai à faixa de peso alto', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null, score: 90 });
    prismaMock.user.findMany.mockResolvedValue([
      { ...closers[0], performanceWeight: 5 },
      { ...closers[1], performanceWeight: 1 },
    ]);
    let counter = 0;
    redisIncrMock.mockImplementation(async () => ++counter);

    const owners: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      owners.push(await assignLeadRoundRobin('org-1', `lead-${i}`));
    }

    expect(owners).toEqual(Array(6).fill('user-a'));
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ scoreBand: 'quente', strategy: 'tenant-weighted-round-robin-v2' }),
      expect.any(String),
    );
  });

  it('Fatia 2: peso proporcional no serviço (5/1 em 60 leads ⇒ 50/10)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null, score: null });
    prismaMock.user.findMany.mockResolvedValue([
      { ...closers[0], performanceWeight: 5 },
      { ...closers[1], performanceWeight: 1 },
    ]);
    let counter = 0;
    redisIncrMock.mockImplementation(async () => ++counter);

    const owners: (string | null)[] = [];
    for (let i = 0; i < 60; i++) {
      owners.push(await assignLeadRoundRobin('org-1', `lead-${i}`));
    }

    expect(owners.filter((o) => o === 'user-a')).toHaveLength(50);
    expect(owners.filter((o) => o === 'user-b')).toHaveLength(10);
  });
});

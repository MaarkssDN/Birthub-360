import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Fatia 1 do roteamento (Agente 47): `assignLeadRoundRobin` usa o seletor
 * determinístico por tenant (ordem canônica `createdAt,id`) com cursor
 * atômico no Redis e claim condicional no lead. Prisma/Redis são mockados;
 * o que se prova aqui é distribuição, guarda de tenant/dono e chave do cursor.
 */
const prismaMock = {
  user: { findMany: vi.fn() },
  organization: { findUnique: vi.fn() },
  lead: { findFirst: vi.fn(), updateMany: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const connectionMock = { incr: vi.fn() };
vi.mock('../../../../lib/queue/redis.js', () => ({ connection: connectionMock }));

const loggerMock = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger: loggerMock }));

const recordLeadFieldChanges = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChanges(...args),
}));

const { assignLeadRoundRobin } = await import('../assignment.service');

const closer = (id: string, createdAt: string) => ({
  id,
  name: `Closer ${id}`,
  createdAt: new Date(createdAt),
  lockedUntil: null,
  routingActive: true,
  performanceWeight: 1,
  vacationStartsAt: null,
  vacationEndsAt: null,
});
const closers = [
  closer('closer-a', '2026-01-01'),
  closer('closer-b', '2026-01-02'),
  closer('closer-c', '2026-01-03'),
];

function arrangeHappyPath() {
  prismaMock.lead.findFirst.mockResolvedValue({ owner: null, score: null });
  prismaMock.user.findMany.mockResolvedValue(closers);
  prismaMock.organization.findUnique.mockResolvedValue({
    routingHotScoreThreshold: 75,
    routingHotWeightThreshold: 3,
  });
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('assignLeadRoundRobin', () => {
  it('retorna null e não consome cursor quando não há CLOSER na organização', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null, score: null });
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.organization.findUnique.mockResolvedValue(null);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBeNull();
    expect(connectionMock.incr).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  });

  it('distribui 99 leads entre 3 closers com desvio máximo de 1', async () => {
    arrangeHappyPath();
    let counter = 0;
    connectionMock.incr.mockImplementation(async () => ++counter);

    const counts = new Map<string, number>();
    for (let i = 0; i < 99; i++) {
      const owner = await assignLeadRoundRobin('org-1', `lead-${i}`);
      expect(owner).not.toBeNull();
      counts.set(owner as string, (counts.get(owner as string) ?? 0) + 1);
    }

    expect([...counts.keys()].sort()).toEqual(['closer-a', 'closer-b', 'closer-c']);
    for (const count of counts.values()) {
      expect(count).toBe(33);
    }
  });

  it('claim é condicional a org + owner null (não sobrescreve dono existente)', async () => {
    arrangeHappyPath();
    connectionMock.incr.mockResolvedValue(1);

    const owner = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null, owner: null },
      data: { owner },
    });
    expect(recordLeadFieldChanges).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner },
      { source: 'round_robin' },
    );
  });

  it('usa a chave de cursor escopada por organização', async () => {
    arrangeHappyPath();
    connectionMock.incr.mockResolvedValue(1);

    await assignLeadRoundRobin('org-42', 'lead-1');

    expect(connectionMock.incr).toHaveBeenCalledWith('roundrobin:org-42:cursor');
  });

  it('empate de createdAt desempata por id na ordem canônica', async () => {
    const tied = [closer('closer-z', '2026-01-01'), closer('closer-a', '2026-01-01')];
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null, score: null });
    prismaMock.organization.findUnique.mockResolvedValue(null);
    prismaMock.user.findMany.mockResolvedValue(tied);
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
    let counter = 0;
    connectionMock.incr.mockImplementation(async () => ++counter);

    const owners = new Set<string>();
    for (let i = 0; i < 2; i++) {
      owners.add((await assignLeadRoundRobin('org-1', `lead-${i}`)) as string);
    }
    // Dois cursores consecutivos sobre 2 elegíveis cobrem os dois, sem repetir.
    expect(owners).toEqual(new Set(['closer-a', 'closer-z']));
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ eligibleRepIds: ['closer-a', 'closer-z'] }),
      expect.any(String),
    );
  });
});

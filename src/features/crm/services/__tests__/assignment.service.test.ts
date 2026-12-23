import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectTenantRoundRobinDeterministic } from '../../../../shared/domain/leadRouting.js';

/**
 * Fatia 1 do roteamento (Agente 47): `assignLeadRoundRobin` usa o seletor
 * determinístico por tenant (ordem canônica `createdAt,id`) com cursor
 * atômico no Redis e claim condicional no lead. Prisma/Redis são mockados;
 * o que se prova aqui é distribuição, guarda de tenant/dono e chave do cursor.
 */
const prismaMock = {
  user: { findMany: vi.fn() },
  lead: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const connectionMock = { incr: vi.fn() };
vi.mock('../../../../lib/queue/redis.js', () => ({ connection: connectionMock }));

const loggerMock = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger: loggerMock }));
vi.mock('../../../../lib/logger.js', () => ({ logger: { warn: vi.fn() } }));

const recordLeadFieldChanges = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChanges(...args),
}));

const { assignLeadRoundRobin } = await import('../assignment.service');

const closers = [
  { id: 'closer-a', name: 'Closer A', createdAt: new Date('2026-01-01') },
  { id: 'closer-b', name: 'Closer B', createdAt: new Date('2026-01-02') },
  { id: 'closer-c', name: 'Closer C', createdAt: new Date('2026-01-03') },
  { id: 'closer-a', role: 'CLOSER', createdAt: new Date('2026-01-01') },
  { id: 'closer-b', role: 'CLOSER', createdAt: new Date('2026-01-02') },
  { id: 'closer-c', role: 'CLOSER', createdAt: new Date('2026-01-03') },
];

function expectedCloser(organizationId: string, cursor: number): string {
  return selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates: closers.map((c) => ({ ...c, active: true, onVacation: false })),
    cursor,
    canonicalOrder: 'createdAt-id',
  }).assignedRepId;
}

function arrangeHappyPath() {
  prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
  prismaMock.user.findMany.mockResolvedValue(closers);
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
}

afterEach(() => {
  vi.clearAllMocks();
});

prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });

describe('assignLeadRoundRobin', () => {
  it('retorna null e não consome cursor quando não há CLOSER na organização', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    prismaMock.user.findMany.mockResolvedValue([]);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBeNull();
    expect(connectionMock.incr).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  });

  it('INCR=1 e INCR=2 avançam deterministicamente no rodízio do tenant', async () => {
    arrangeHappyPath();
    connectionMock.incr.mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    const first = await assignLeadRoundRobin('org-1', 'lead-1');
    const second = await assignLeadRoundRobin('org-1', 'lead-2');

    expect(first).toBe(expectedCloser('org-1', 0));
    expect(second).toBe(expectedCloser('org-1', 1));
    expect(first).not.toBe(second);
    expect(prismaMock.lead.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'lead-1', organizationId: 'org-1', owner: null, deletedAt: null },
      data: { owner: first },
    expect(result).toBe('closer-a');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      data: { owner: 'closer-a' },
    });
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
    const tied = [
      { id: 'closer-z', name: 'Z', createdAt: new Date('2026-01-01') },
      { id: 'closer-a', name: 'A', createdAt: new Date('2026-01-01') },
    ];
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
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

import { afterEach, describe, expect, it, vi } from 'vitest';

const prismaMock = {
  lead: { findMany: vi.fn() },
  user: { findFirst: vi.fn() },
};

vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { PrismaCopilotoIaRepository } = await import('../PrismaCopilotoIaRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCopilotoIaRepository.searchLeadsByName — ownership antes do take', () => {
  it('com ownerUserId filtra owner (id ou nome legado do mesmo tenant) na query, com take e ordem determinística', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ name: 'Dono Um' });
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', title: 'Próprio', company: null, contact: null },
    ]);
    const repo = new PrismaCopilotoIaRepository();

    const results = await repo.searchLeadsByName('org-1', 'lead', 10, 'dono-1');

    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { id: 'dono-1', organizationId: 'org-1' },
      select: { name: true },
    });
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          owner: { in: ['dono-1', 'Dono Um'] },
        }),
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 10,
      }),
    );
    expect(results).toEqual([
      { id: 'lead-1', title: 'Próprio', companyName: null, contactName: null },
    ]);
  });

  it('usuário fora do tenant não casa por nome: só o id entra no filtro', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.lead.findMany.mockResolvedValue([]);
    const repo = new PrismaCopilotoIaRepository();

    await repo.searchLeadsByName('org-1', 'lead', 10, 'estranho');

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ owner: { in: ['estranho'] } }),
      }),
    );
  });

  it('sem ownerUserId (GESTOR/worker) busca o tenant sem filtro de owner', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    const repo = new PrismaCopilotoIaRepository();

    await repo.searchLeadsByName('org-1', 'lead', 10);

    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    const arg = prismaMock.lead.findMany.mock.calls[0][0];
    expect(arg.where.organizationId).toBe('org-1');
    expect(arg.where).not.toHaveProperty('owner');
    expect(arg.take).toBe(10);
  });
});

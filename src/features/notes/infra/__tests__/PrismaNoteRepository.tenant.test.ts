import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-TENANT-4: entidade soft-deletada não recebe nota; delete escopado pelo pai. */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  note: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
  timelineEvent: { create: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { PrismaNoteRepository } = await import('../PrismaNoteRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaNoteRepository — tenant', () => {
  it('verifyEntity exige deletedAt null', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);
    const repo = new PrismaNoteRepository();

    await expect(repo.verifyEntity('org-1', 'lead', 'lead-1')).resolves.toBe(false);
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
    });
  });

  it('delete usa deleteMany escopado pelo organizationId do pai', async () => {
    prismaMock.note.findUnique.mockResolvedValue({
      id: 'note-1',
      lead: { organizationId: 'org-1' },
      company: null,
      contact: null,
    });
    prismaMock.note.deleteMany.mockResolvedValue({ count: 1 });
    const repo = new PrismaNoteRepository();

    await repo.delete('org-1', 'note-1');

    expect(prismaMock.note.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 'note-1',
        OR: [
          { lead: { organizationId: 'org-1' } },
          { company: { organizationId: 'org-1' } },
          { contact: { organizationId: 'org-1' } },
        ],
      },
    });
  });

  it('delete de nota de outro tenant → 404 sem deletar', async () => {
    prismaMock.note.findUnique.mockResolvedValue({
      id: 'note-1',
      lead: { organizationId: 'org-2' },
      company: null,
      contact: null,
    });
    const repo = new PrismaNoteRepository();

    await expect(repo.delete('org-1', 'note-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.note.deleteMany).not.toHaveBeenCalled();
  });
});

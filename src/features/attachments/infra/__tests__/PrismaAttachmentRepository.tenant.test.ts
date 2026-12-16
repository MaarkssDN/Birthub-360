import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-TENANT-5: entidade soft-deletada não recebe anexo; delete escopado no tenant. */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  attachment: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { PrismaAttachmentRepository } = await import('../PrismaAttachmentRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaAttachmentRepository — tenant', () => {
  it('verifyEntity exige deletedAt null', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);
    const repo = new PrismaAttachmentRepository();

    await expect(repo.verifyEntity('org-1', 'company', 'company-1')).resolves.toBe(false);
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'company-1', organizationId: 'org-1', deletedAt: null },
    });
  });

  it('delete grava com where {id, organizationId}', async () => {
    prismaMock.attachment.findFirst.mockResolvedValue({ id: 'att-1' });
    prismaMock.attachment.delete.mockResolvedValue({ id: 'att-1' });
    const repo = new PrismaAttachmentRepository();

    await repo.delete('org-1', 'att-1');

    expect(prismaMock.attachment.delete).toHaveBeenCalledWith({
      where: { id: 'att-1', organizationId: 'org-1' },
    });
  });
});

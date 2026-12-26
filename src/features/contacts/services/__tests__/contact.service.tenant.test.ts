import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-TENANT-8: update não transfere tenant nem ressuscita soft-deletado. */
const prismaMock = {
  contact: { findFirst: vi.fn(), update: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../prospecting/services/enrichment.service.js', () => ({
  enrichCompany: vi.fn(),
}));

const { ContactService } = await import('../contact.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('ContactService.update — tenant', () => {
  it('descarta organizationId/deletedAt do payload e exige contato não soft-deletado', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'contact-1' });
    const service = new ContactService();

    await service.update('org-1', 'contact-1', {
      name: 'Novo nome',
      organizationId: 'org-2',
      deletedAt: new Date(),
    } as never);

    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
    });
    const call = prismaMock.contact.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'contact-1', organizationId: 'org-1', deletedAt: null });
    expect(call.data.organizationId).toBeUndefined();
    expect(call.data.deletedAt).toBeUndefined();
    expect(call.data.id).toBeUndefined();
  });
});

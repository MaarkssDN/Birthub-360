import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-TENANT-3: documento comercial validava tenant de lead/company/contact
 * isoladamente, mas aceitava contato de outra empresa, empresa divergente da do
 * lead e vínculo soft-deletado.
 */
const txMock = {
  lead: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  crmCommercialDocument: { create: vi.fn() },
  crmCommercialDocumentVersion: { create: vi.fn() },
};

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {},
  runInTransaction: vi.fn((fn: (tx: unknown) => unknown) => fn(txMock)),
}));
vi.mock('../PrismaDiscountAuthorityGuard.js', () => ({
  assertDiscountAuthorityWithinTransaction: vi.fn().mockResolvedValue(undefined),
}));

const { PrismaCrmDocumentRepository } = await import('../PrismaCrmDocumentRepository.js');

const INPUT = {
  type: 'Proposta',
  title: 'Proposta teste',
  currency: 'BRL',
  lineItems: [],
  leadId: 'lead-1',
  companyId: 'company-1',
  contactId: 'contact-1',
} as never;

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCrmDocumentRepository.createDocument — coerência de vínculos', () => {
  it('rejeita contato de outra empresa (mesmo tenant), sem gravar', async () => {
    txMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      companyId: 'company-1',
      contactId: 'contact-1',
    });
    txMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    txMock.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'company-2' });
    const repo = new PrismaCrmDocumentRepository({} as never);

    await expect(repo.createDocument('org-1', INPUT)).rejects.toMatchObject({ statusCode: 400 });
    expect(txMock.crmCommercialDocument.create).not.toHaveBeenCalled();
    expect(txMock.contact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
  });

  it('rejeita empresa divergente da empresa do lead', async () => {
    txMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      companyId: 'company-9',
      contactId: null,
    });
    txMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    const repo = new PrismaCrmDocumentRepository({} as never);

    await expect(repo.createDocument('org-1', INPUT)).rejects.toMatchObject({ statusCode: 400 });
    expect(txMock.crmCommercialDocument.create).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-TENANT-FK-GUARD-20261215 — ContactService aceitava `companyId` do
 * payload sem conferir o tenant (o PrismaContactRepository já conferia).
 * Empresa de outra organização não pode nascer vinculada ao contato.
 */
const m = vi.hoisted(() => ({
  companyFindFirst: vi.fn(),
  contactCreate: vi.fn(),
  contactFindFirst: vi.fn(),
  contactUpdate: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    company: { findFirst: m.companyFindFirst },
    contact: { create: m.contactCreate, findFirst: m.contactFindFirst, update: m.contactUpdate },
  },
}));

vi.mock('../../../prospecting/services/enrichment.service.js', () => ({
  enrichCompany: vi.fn(),
}));

import { ContactService } from '../contact.service.js';

const service = new ContactService();

beforeEach(() => {
  vi.clearAllMocks();
  m.contactCreate.mockResolvedValue({ id: 'ct-1' });
  m.contactFindFirst.mockResolvedValue({ id: 'ct-1', organizationId: 'org-a' });
  m.contactUpdate.mockResolvedValue({ id: 'ct-1' });
});

describe('ContactService — guarda de FK por tenant', () => {
  it('create rejeita companyId de outra organização sem gravar', async () => {
    m.companyFindFirst.mockResolvedValue(null);
    await expect(
      service.create('org-a', { name: 'Ana', companyId: 'co-de-outro-tenant' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(m.contactCreate).not.toHaveBeenCalled();
  });

  it('create aceita companyId do próprio tenant', async () => {
    m.companyFindFirst.mockResolvedValue({ id: 'co-1' });
    await expect(
      service.create('org-a', { name: 'Ana', companyId: 'co-1' } as never),
    ).resolves.toMatchObject({ id: 'ct-1' });
    expect(m.companyFindFirst).toHaveBeenCalledWith({
      where: { id: 'co-1', organizationId: 'org-a', deletedAt: null },
      select: { id: true },
    });
  });

  it('update rejeita trocar para companyId de outra organização', async () => {
    m.companyFindFirst.mockResolvedValue(null);
    await expect(
      service.update('org-a', 'ct-1', { companyId: 'co-de-outro-tenant' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(m.contactUpdate).not.toHaveBeenCalled();
  });
});

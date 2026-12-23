import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-67: fronteira Prisma do lookup/busca de lead normaliza artefato de cópia. */
const prismaMock = {
  lead: { count: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  company: { count: vi.fn() },
  contact: { count: vi.fn(), findFirst: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/crypto/piiIndex.js', () => ({
  contactSearchIndexClauses: vi.fn(() => []),
}));

const { PrismaCopilotoIaRepository } = await import('../PrismaCopilotoIaRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCopilotoIaRepository — lookup/busca de lead com artefato de cópia', () => {
  it('searchLeadsByName direto casa organização e nome na forma limpa', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      {
        id: 'lead-1',
        title: 'Maria Silva',
        company: { tradeName: 'Acme', legalName: null },
        contact: { name: 'Maria' },
      },
    ]);
    const repo = new PrismaCopilotoIaRepository();

    await expect(repo.searchLeadsByName('ｏｒｇ-１', 'Ｍａｒｉａ\u200b', 10)).resolves.toEqual([
      { id: 'lead-1', title: 'Maria Silva', companyName: 'Acme', contactName: 'Maria' },
    ]);
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          OR: [
            { title: { contains: 'Maria', mode: 'insensitive' } },
            { contact: { name: { contains: 'Maria', mode: 'insensitive' } } },
            { company: { tradeName: { contains: 'Maria', mode: 'insensitive' } } },
            { company: { legalName: { contains: 'Maria', mode: 'insensitive' } } },
          ],
        },
        take: 10,
      }),
    );
  });

  it('searchLeadsByName só-invisível não consulta tenant fantasma nem varre por nome vazio', async () => {
    const repo = new PrismaCopilotoIaRepository();

    await expect(repo.searchLeadsByName('\u200b\ufeff', 'Maria', 10)).resolves.toEqual([]);
    await expect(repo.searchLeadsByName('org-1', '\u200b', 10)).resolves.toEqual([]);
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('findLeadByLookup casa organização na forma limpa e só-invisível não consulta', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      title: null,
      company: null,
      contact: null,
    });
    const repo = new PrismaCopilotoIaRepository();

    await expect(repo.findLeadByLookup('ｏｒｇ-１', 'ｌｅａｄ-１')).resolves.toEqual({
      id: 'lead-1',
      title: null,
      companyName: null,
      contactName: null,
    });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', id: 'lead-1' } }),
    );

    vi.clearAllMocks();
    await expect(repo.findLeadByLookup('\u200b', 'lead-1')).resolves.toBeNull();
    await expect(repo.findLeadByLookup('org-1', '\u200b')).resolves.toBeNull();
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.findFirst).not.toHaveBeenCalled();
  });

  it('exists de lead/empresa/contato casa ids na forma limpa e só-invisível é falso sem consultar', async () => {
    prismaMock.lead.count.mockResolvedValue(1);
    prismaMock.company.count.mockResolvedValue(1);
    prismaMock.contact.count.mockResolvedValue(1);
    const repo = new PrismaCopilotoIaRepository();

    await expect(repo.leadExists('ｏｒｇ-１', 'ｌｅａｄ-１')).resolves.toBe(true);
    await expect(repo.companyExists('org-1', 'ｃｏｍｐａｎｙ-１')).resolves.toBe(true);
    await expect(repo.contactExists('org-1', 'ｃｏｎｔａｃｔ-１')).resolves.toBe(true);
    expect(prismaMock.lead.count).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
    });
    expect(prismaMock.company.count).toHaveBeenCalledWith({
      where: { id: 'company-1', organizationId: 'org-1' },
    });
    expect(prismaMock.contact.count).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1' },
    });

    vi.clearAllMocks();
    await expect(repo.leadExists('\u200b', 'lead-1')).resolves.toBe(false);
    await expect(repo.companyExists('org-1', '\u200b')).resolves.toBe(false);
    await expect(repo.contactExists('org-1', '\u200b')).resolves.toBe(false);
    expect(prismaMock.lead.count).not.toHaveBeenCalled();
    expect(prismaMock.company.count).not.toHaveBeenCalled();
    expect(prismaMock.contact.count).not.toHaveBeenCalled();
  });
});

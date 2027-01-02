import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PROSPECCAO-44 — a fronteira do adaptador Prisma de enriquecimento comparava
 * tenant/id/leadId/domínio crus. Cópia de PDF/planilha/página ou chamador interno/IA traz
 * esses campos em largura total ou com zero-width: `organizationId: 'ｏｒｇ-１\u200b'`
 * consultava tenant fantasma (empresa real "não encontrada", sinal de crawl/enriquecimento
 * perdido em silêncio), id fullwidth virava 404 falso, domínio `ｅｘａｍｐｌｅ．ｃｏｍ`
 * nunca casava o website gravado na forma limpa (e vice-versa: website legado gravado na
 * variante nunca casava a consulta limpa) e só-invisível passava como presente.
 */
const prismaMock = {
  company: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  lead: { findFirst: vi.fn() },
  contact: { findMany: vi.fn(), createMany: vi.fn() },
  enrichmentLog: { create: vi.fn(), deleteMany: vi.fn() },
};

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  withRlsContext: vi.fn(),
}));

const { PrismaEnrichmentRepository } = await import('../PrismaEnrichmentRepository');

const repo = new PrismaEnrichmentRepository();

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaEnrichmentRepository — tenant/id/lead copiados (FIX-PROSPECCAO-44)', () => {
  it('tenant/id/leadId em variante consultam a forma limpa; só-invisível não consulta', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'co-1' });
    prismaMock.lead.findFirst.mockResolvedValue({ companyId: 'co-1' });

    await repo.findCompanyById('ｃｏ-１\u200b', 'ｏｒｇ-１\ufeff');
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'co-1', organizationId: 'org-1' },
    });

    await repo.findLeadCompanyId('ｌｅａｄ-１\u200b', 'ｏｒｇ-１');
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      select: { companyId: true },
    });

    // Só-invisível vale como ausente: nunca consulta tenant/id fantasma.
    await expect(repo.findCompanyById('\u200b\ufeff', 'org-1')).resolves.toBeNull();
    await expect(repo.findCompanyById('co-1', '\u200b')).resolves.toBeNull();
    await expect(repo.findLeadCompanyId('\u200b', 'org-1')).resolves.toBeNull();
    expect(prismaMock.company.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.lead.findFirst).toHaveBeenCalledTimes(1);
  });

  it('domínio copiado casa o website limpo e website legado na variante casa a consulta limpa', async () => {
    // Consulta em variante × website gravado limpo.
    prismaMock.company.findMany.mockResolvedValue([
      { id: 'co-1', website: 'https://www.example.com.br/contato' },
      { id: 'co-2', website: 'https://notexample.com.br' },
    ]);
    prismaMock.company.findFirst.mockResolvedValue({ id: 'co-1' });

    const found = await repo.findCompanyByWebsiteDomain(
      'ｏｒｇ-１\u200b',
      'ｅｘａｍｐｌｅ．ｃｏｍ．ｂｒ\ufeff',
    );
    expect(found).toEqual({ id: 'co-1' });
    // Leitura final também amarrada ao tenant (findFirst id+organizationId).
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'co-1', organizationId: 'org-1' },
    });
    expect(prismaMock.company.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          website: { contains: 'example.com.br', mode: 'insensitive' },
        },
      }),
    );

    // Consulta limpa × website legado gravado na variante (esquema/host fullwidth).
    prismaMock.company.findMany.mockResolvedValue([
      { id: 'co-3', website: 'ｈｔｔｐｓ：／／ｗｗｗ．ｌｅｇａｄｏ．ｃｏｍ．ｂｒ／sobre' },
    ]);
    prismaMock.company.findFirst.mockResolvedValue({ id: 'co-3' });

    const legacy = await repo.findCompanyByWebsiteDomain('org-1', 'legado.com.br');
    expect(legacy).toEqual({ id: 'co-3' });

    // Domínio/tenant só-invisível não consulta fantasma.
    await expect(repo.findCompanyByWebsiteDomain('org-1', '\u200b\ufeff')).resolves.toBeNull();
    await expect(repo.findCompanyByWebsiteDomain('\u200b', 'example.com.br')).resolves.toBeNull();
    expect(prismaMock.company.findMany).toHaveBeenCalledTimes(2);
  });
});

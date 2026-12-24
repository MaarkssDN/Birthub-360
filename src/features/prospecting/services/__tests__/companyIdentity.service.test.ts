import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regressão de um bug P1 real: o fallback de resolução de identidade por nome (quando não há
 * CNPJ confiável) não filtrava `deletedAt: null`, diferente do path de CNPJ (que inclui
 * deletados de propósito documentado). Isso podia reabrir/reanexar uma empresa soft-deletada só
 * por coincidência de nome fantasia — o Lead novo criado em cima dela ficava órfão, porque
 * enrichmentCascade.service.ts filtra deletedAt: null e trataria a empresa como inexistente.
 */
const prismaMock = {
  company: { findFirst: vi.fn(), findUnique: vi.fn() },
};

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  withRlsContext: vi.fn(),
}));

const { resolveCompanyIdentity } = await import('../companyIdentity.service');

afterEach(() => {
  vi.clearAllMocks();
});

describe('resolveCompanyIdentity — fallback por nome não reabre empresa soft-deletada', () => {
  it('filtra deletedAt: null na query de fallback por nome (sem CNPJ informado)', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);

    await resolveCompanyIdentity({
      organizationId: 'org-1',
      tradeName: 'Acme Ltda',
    });

    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({ organizationId: 'org-1', deletedAt: null }),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  });

  it('continua encontrando normalmente uma empresa ativa (não deletada) por nome', async () => {
    const activeCompany = { id: 'c1', tradeName: 'Acme Ltda', deletedAt: null };
    prismaMock.company.findFirst.mockResolvedValue(activeCompany);

    const result = await resolveCompanyIdentity({
      organizationId: 'org-1',
      tradeName: 'Acme Ltda',
    });

    expect(result).toEqual({ company: activeCompany, method: 'name-heuristic' });
  });
});

describe('resolveCompanyIdentity — limites (FIX-PROSPECCAO-10)', () => {
  it('tenant ou nome vazios não consultam o banco nem casam empresa vazia', async () => {
    const result = await resolveCompanyIdentity({ organizationId: ' ', tradeName: '  ' });
    expect(result).toEqual({ company: null, method: 'none' });
    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();
  });
});

describe('resolveCompanyIdentity — artefato de cópia (FIX-PROSPECCAO-43)', () => {
  it('tenant/nome fullwidth ou com zero-width consultam a forma limpa', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);

    await resolveCompanyIdentity({
      organizationId: 'ｏｒｇ-１\u200b',
      tradeName: 'Ａｃｍｅ\ufeff Ｌｔｄａ',
      legalName: 'Ａｃｍｅ Ｓ．Ａ．',
    });

    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        deletedAt: null,
        OR: [
          { tradeName: { equals: 'Acme Ltda', mode: 'insensitive' } },
          { legalName: { equals: 'Acme S.A.', mode: 'insensitive' } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  });

  it('tenant ou nome só-invisível não consulta tenant/empresa fantasma; legalName só-invisível cai para o tradeName', async () => {
    const ghostTenant = await resolveCompanyIdentity({
      organizationId: '\u200b\ufeff',
      tradeName: 'Acme Ltda',
    });
    const ghostName = await resolveCompanyIdentity({
      organizationId: 'org-1',
      tradeName: '\u200b\ufeff',
    });
    expect(ghostTenant).toEqual({ company: null, method: 'none' });
    expect(ghostName).toEqual({ company: null, method: 'none' });
    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();

    prismaMock.company.findFirst.mockResolvedValue(null);
    await resolveCompanyIdentity({
      organizationId: 'org-1',
      tradeName: 'Acme Ltda',
      legalName: '\u200b\ufeff',
    });
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { tradeName: { equals: 'Acme Ltda', mode: 'insensitive' } },
            { legalName: { equals: 'Acme Ltda', mode: 'insensitive' } },
          ],
        }),
      }),
    );
  });
});

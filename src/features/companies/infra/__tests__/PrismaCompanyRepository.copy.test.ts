import { afterEach, describe, expect, it, vi } from 'vitest';

const prismaMock = {
  company: {
    findMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  $transaction: vi.fn(),
};

vi.mock('../../../../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../../../../config/env', () => ({ env: { ENABLE_SEARCH: false } }));

const { PrismaCompanyRepository } = await import('../PrismaCompanyRepository.js');
const { companySchema } = await import('../../../../lib/zod.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('FIX-LEADS-50 — empresas com invisível/fullwidth de cópia', () => {
  it('companySchema: nomes/status/listas/cnpj copiados normalizam, opcional só-invisível vira null', () => {
    const parsed = companySchema.parse({
      legalName: 'Ａｃｍｅ\u200b Ｌｔｄａ',
      tradeName: 'Ａｃｍｅ\ufeff',
      cnpj: '１１．２２２．３３３／０００１-８１',
      segment: '\u200b\ufeff',
      website: 'ｗｗｗ．ａｃｍｅ．ｃｏｍ．ｂｒ\u200b',
      phones: ['（１１） ９９９９９-８８８８', '(11) 99999-8888'],
      emails: ['Ｃｏｎｔａｔｏ＠Ａｃｍｅ．ｃｏｍ'],
      tags: ['ｖｉｐ\u200b', 'vip'],
      status: 'Ｅｍ ａｎáｌｉｓｅ\u200b',
    });

    expect(parsed.legalName).toBe('Acme Ltda');
    expect(parsed.tradeName).toBe('Acme');
    expect(parsed.cnpj).toBe('11222333000181');
    expect(parsed.segment).toBeNull();
    expect(parsed.website).toBe('www.acme.com.br');
    expect(parsed.phones).toEqual(['(11) 99999-8888']);
    expect(parsed.emails).toEqual(['contato@acme.com']);
    expect(parsed.tags).toEqual(['vip']);
    expect(parsed.status).toBe('Em análise');
  });

  it('companySchema: nome só-invisível é rejeitado na borda', () => {
    expect(() => companySchema.parse({ legalName: '\u200b\ufeff', tradeName: 'Acme' })).toThrow();
    expect(() => companySchema.parse({ legalName: 'Acme Ltda', tradeName: '\u200b' })).toThrow();
  });

  it('leitura: tenant/id/busca copiados casam a forma limpa; tenant só-invisível é 400 sem consultar', async () => {
    const repo = new PrismaCompanyRepository();
    prismaMock.$transaction.mockResolvedValue([[], 0]);
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c-1', status: 'Ativo' });

    await repo.findAllWithFilters('ｏｒｇ-１\ufeff', 'Ａｃｍｅ\u200b', 1, 20);
    const where = prismaMock.company.findMany.mock.calls[0]?.[0]?.where;
    expect(where.organizationId).toBe('org-1');
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { tradeName: { contains: 'Acme', mode: 'insensitive' } },
        { legalName: { contains: 'Acme', mode: 'insensitive' } },
      ]),
    );

    await repo.findById('ｏｒｇ-１', 'ｃ-１\u200b');
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c-1', organizationId: 'org-1' } }),
    );

    await expect(repo.findById('\u200b\ufeff', 'c-1')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('escrita direta: create/update copiados gravam limpo; só-invisível/status inválido é 400 sem gravar', async () => {
    const repo = new PrismaCompanyRepository();
    prismaMock.company.create.mockResolvedValue({ id: 'c-1', status: 'Em_analise' });
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c-1', status: 'Ativo' });
    prismaMock.company.update.mockResolvedValue({ id: 'c-1', status: 'Ativo' });

    await repo.create('ｏｒｇ-１\ufeff', {
      legalName: 'Ａｃｍｅ\u200b Ｌｔｄａ',
      tradeName: 'Ａｃｍｅ',
      cnpj: '１１２２２３３３０００１８１',
      segment: '\u200b',
      emails: ['Ｃｏｎｔａｔｏ＠Ａｃｍｅ．ｃｏｍ'],
      tags: ['ｖｉｐ\u200b'],
      status: 'Ｅｍ ａｎáｌｉｓｅ',
    } as never);
    expect(prismaMock.company.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        legalName: 'Acme Ltda',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        segment: null,
        emails: ['contato@acme.com'],
        tags: ['vip'],
        status: 'Em_analise',
      }),
    });

    await repo.update('ｏｒｇ-１', 'ｃ-１\u200b', { tradeName: 'Ａｃｍｅ Ｎｏｖａ' } as never);
    expect(prismaMock.company.update).toHaveBeenCalledWith({
      where: { id: 'c-1', organizationId: 'org-1' },
      data: expect.objectContaining({ tradeName: 'Acme Nova' }),
    });

    await expect(
      repo.create('org-1', { legalName: 'Acme Ltda', tradeName: '\u200b' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      repo.create('org-1', { tradeName: 'Acme', status: 'Ｐａｕｓａｄｏ' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.company.create).toHaveBeenCalledTimes(1);
  });
});

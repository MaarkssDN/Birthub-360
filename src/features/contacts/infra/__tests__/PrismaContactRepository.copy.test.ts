import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-49: a fronteira de contatos seguia crua — tenant/id/companyId,
 * nome/cargo/departamento/canais/status e busca/ordenação copiados de
 * PDF/planilha/página (largura total ou zero-width) consultavam/gravavam
 * fantasma, status válido era rejeitado e só-invisível passava como presente.
 */
const prismaMock = {
  company: { findFirst: vi.fn() },
  contact: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
};

vi.mock('../../../../lib/prisma', () => ({
  prisma: prismaMock,
  runInTransaction: vi.fn((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)),
}));

const { PrismaContactRepository } = await import('../PrismaContactRepository.js');
const { contactSchema, contactUpdateSchema } = await import('../../../../lib/zod.js');
const { parseContactSort } = await import('../../presentation/ContactController.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('FIX-LEADS-49 — contatos com invisível/fullwidth de cópia', () => {
  it('schema: nome/cargo/canais/status/companyId em variante casam a forma limpa', () => {
    const parsed = contactSchema.parse({
      name: 'Ａｎａ\u200b Ｓｉｌｖａ',
      role: 'Ｇｅｒｅｎｔｅ\ufeff',
      department: '\u200b',
      phone: '（１１） ９９９９９-８８８８',
      email: 'ＡＮＡ@ＥＸＥＭＰＬＯ.ＣＯＭ',
      linkedin: '\u200b\ufeff',
      status: 'Ａｔｉｖｏ\u200b',
      companyId: 'ｃｏｍｐａｎｙ-１\u200b',
    });
    expect(parsed).toMatchObject({
      name: 'Ana Silva',
      role: 'Gerente',
      department: null,
      phone: '(11) 99999-8888',
      email: 'ana@exemplo.com',
      linkedin: null,
      status: 'Ativo',
      companyId: 'company-1',
    });
    expect(contactUpdateSchema.parse({ status: 'Ｉｎａｔｉｖｏ' }).status).toBe('Inativo');
    expect(() => contactSchema.parse({ name: '\u200b\ufeff', companyId: 'company-1' })).toThrow();
    expect(() => contactSchema.parse({ name: 'Ana', companyId: '\u200b\ufeff' })).toThrow();
  });

  it('repositório: leitura/busca/ordenação em variante consultam a forma limpa', async () => {
    prismaMock.contact.findMany.mockResolvedValue([]);
    prismaMock.contact.count.mockResolvedValue(0);
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct-1' });
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('ｏｒｇ-１\ufeff', 'Ａｎａ\u200b', 1, 50, {
      field: 'ｎａｍｅ' as never,
      direction: 'ａｓｃ' as never,
    });
    const findManyArg = prismaMock.contact.findMany.mock.calls[0][0];
    expect(findManyArg.where.organizationId).toBe('org-1');
    expect(findManyArg.where.OR[0]).toEqual({ name: { contains: 'Ana', mode: 'insensitive' } });
    expect(findManyArg.orderBy).toEqual([{ name: 'asc' }, { id: 'asc' }]);

    await repo.findById('ｏｒｇ-１', 'ｃｔ-１\u200b');
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'ct-1', organizationId: 'org-1' } }),
    );

    expect(parseContactSort('ｓｅｎｉｏｒｉｔｙ\u200b', 'ｄｅｓｃ')).toEqual({
      field: 'seniority',
      direction: 'desc',
    });
  });

  it('repositório: escrita em variante grava limpo; só-invisível é 400 sem consultar/gravar', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.create.mockResolvedValue({ id: 'ct-1' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct-1' });
    const repo = new PrismaContactRepository();

    await repo.create('ｏｒｇ-１\ufeff', {
      name: 'Ａｎａ\u200b Ｓｉｌｖａ',
      role: '\u200b',
      email: 'ＡＮＡ@ＥＸＥＭＰＬＯ.ＣＯＭ',
      status: 'Ａｔｉｖｏ',
      companyId: 'ｃｏｍｐａｎｙ-１\u200b',
      birthDate: '１９９０-０１-０２',
    } as never);
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'company-1', organizationId: 'org-1', deletedAt: null },
      select: { id: true },
    });
    expect(prismaMock.contact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        name: 'Ana Silva',
        role: null,
        email: 'ana@exemplo.com',
        status: 'Ativo',
        companyId: 'company-1',
        birthDate: new Date('1990-01-02'),
      }),
    });

    await expect(repo.findById('\u200b\ufeff', 'ct-1')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      repo.create('org-1', { name: '\u200b', companyId: 'company-1' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      repo.update('org-1', 'ｃｔ-１', { status: 'Congelado' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.contact.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.contact.update).not.toHaveBeenCalled();
  });
});

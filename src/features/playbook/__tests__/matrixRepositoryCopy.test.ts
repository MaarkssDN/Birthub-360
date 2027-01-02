import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Fronteira Prisma das matrizes (FIX-PLAYBOOKS-34): chamador direto aqui
 * (roleplay, promoção curada, IA/interno) não passa pelo use case da
 * FIX-PLAYBOOKS-32 — tenant/id/brand e campo máquina/rótulo em variante de
 * cópia consultavam/gravavam fantasma e só-invisível passava como presente.
 */
const modelMock = () => ({
  findMany: vi.fn(),
  count: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
});

const prismaMock = {
  objectionMatrixItem: modelMock(),
  qualificationMatrixItem: modelMock(),
  $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
};

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { PrismaObjectionMatrixRepository } = await import(
  '../objection-matrix/infra/PrismaObjectionMatrixRepository.js'
);
const { PrismaQualificationMatrixRepository } = await import(
  '../qualification-matrix/infra/PrismaQualificationMatrixRepository.js'
);

afterEach(() => {
  vi.clearAllMocks();
});

describe('repositórios Prisma das matrizes — cópia invisível/fullwidth (FIX-PLAYBOOKS-34)', () => {
  it('objeção: lista/busca/cria/atualiza/remove na forma limpa e não move tenant/id no update', async () => {
    const repo = new PrismaObjectionMatrixRepository();
    prismaMock.objectionMatrixItem.findMany.mockResolvedValue([]);
    prismaMock.objectionMatrixItem.count.mockResolvedValue(0);
    prismaMock.objectionMatrixItem.findFirst.mockResolvedValue({ id: 'item-1' });
    prismaMock.objectionMatrixItem.create.mockResolvedValue({ id: 'item-1' });
    prismaMock.objectionMatrixItem.update.mockResolvedValue({ id: 'item-1' });
    prismaMock.objectionMatrixItem.delete.mockResolvedValue({ id: 'item-1' });

    await repo.findAllWithFilters('ｏｒｇ-１\u200b', 'ｇｅｒａｌ\ufeff', 1, 50);
    expect(prismaMock.objectionMatrixItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', brand: 'geral' } }),
    );

    await repo.findAllWithFilters('org-1', '\u200b\ufeff', 1, 50);
    expect(prismaMock.objectionMatrixItem.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } }),
    );

    await repo.findById('ｏｒｇ-１', 'ｉｔｅｍ\u200b-１');
    expect(prismaMock.objectionMatrixItem.findFirst).toHaveBeenCalledWith({
      where: { id: 'item-1', organizationId: 'org-1' },
    });

    await repo.create('ｏｒｇ-１\u200b', {
      id: 'ｉｔｅｍ-１',
      organizationId: 'ｏｒｇ-fantasma',
      brand: 'ｇｅｒａｌ',
      segment: 'Ｓａúｄｅ\u200b',
      persona: 'Ｄｉｒｅｔｏｒ\u00a0Comercial',
      objectionTitle: 'Ｐｒｅçｏ\ufeff alto',
      objectionText: 'Está caro.',
      responseScript: 'Entendo; vamos olhar o retorno.',
      keyDifferentiator: 'Implantação assistida.',
    } as never);
    expect(prismaMock.objectionMatrixItem.create).toHaveBeenCalledWith({
      data: {
        id: 'item-1',
        organizationId: 'org-1',
        brand: 'geral',
        segment: 'Saúde',
        persona: 'Diretor Comercial',
        objectionTitle: 'Preço alto',
        objectionText: 'Está caro.',
        responseScript: 'Entendo; vamos olhar o retorno.',
        keyDifferentiator: 'Implantação assistida.',
      },
    });

    await repo.update('ｏｒｇ-１', 'ｉｔｅｍ-１\u200b', {
      id: 'ｉｔｅｍ-２',
      organizationId: 'ｏｒｇ-２',
      brand: 'ｇｅｒａｌ\ufeff',
      segment: 'Ｌｏｇíｓｔｉｃａ',
      persona: 'Ｇｅｒｅｎｔｅ\u00a0de Operações',
      objectionTitle: 'Ｐｒａｚｏ\u200b',
    } as never);
    expect(prismaMock.objectionMatrixItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1', organizationId: 'org-1' },
      data: {
        brand: 'geral',
        segment: 'Logística',
        persona: 'Gerente de Operações',
        objectionTitle: 'Prazo',
      },
    });

    await repo.delete('ｏｒｇ-１\ufeff', 'ｉｔｅｍ-１');
    expect(prismaMock.objectionMatrixItem.delete).toHaveBeenCalledWith({
      where: { id: 'item-1', organizationId: 'org-1' },
    });
  });

  it('qualificação: lista/cria/atualiza brand/framework/categoria/segmento/persona na forma limpa', async () => {
    const repo = new PrismaQualificationMatrixRepository();
    prismaMock.qualificationMatrixItem.findMany.mockResolvedValue([]);
    prismaMock.qualificationMatrixItem.count.mockResolvedValue(0);
    prismaMock.qualificationMatrixItem.findFirst.mockResolvedValue({ id: 'item-1' });
    prismaMock.qualificationMatrixItem.create.mockResolvedValue({ id: 'item-1' });
    prismaMock.qualificationMatrixItem.update.mockResolvedValue({ id: 'item-1' });

    await repo.findAllWithFilters('ｏｒｇ-１\u200b', 'ｇｅｒａｌ', 1, 50);
    expect(prismaMock.qualificationMatrixItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', brand: 'geral' } }),
    );

    await repo.create('ｏｒｇ-１', {
      organizationId: 'ｏｒｇ-fantasma',
      brand: 'ｇｅｒａｌ\ufeff',
      segment: 'Ｔｒａｎｓｐｏｒｔｅ\u200b',
      persona: 'Ｇｅｒｅｎｔｅ\u00a0de Operações',
      framework: 'ＳＰＩＮ',
      questionCategory: 'Ｓｉｔｕａçãｏ\u200b',
      questionText: 'Como vocês medem isso hoje?',
      idealAnswer: 'Com planilha manual.',
    } as never);
    expect(prismaMock.qualificationMatrixItem.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-1',
        brand: 'geral',
        segment: 'Transporte',
        persona: 'Gerente de Operações',
        framework: 'SPIN',
        questionCategory: 'Situação',
        questionText: 'Como vocês medem isso hoje?',
        idealAnswer: 'Com planilha manual.',
      },
    });

    await repo.update('ｏｒｇ-１\u200b', 'ｉｔｅｍ-１', {
      id: 'ｉｔｅｍ-２',
      organizationId: 'ｏｒｇ-２',
      framework: 'ＢＡＮＴ\ufeff',
      questionCategory: 'Ｐｒｏｂｌｅｍａ',
      segment: 'Ｌｏｇíｓｔｉｃａ\u200b',
    } as never);
    expect(prismaMock.qualificationMatrixItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1', organizationId: 'org-1' },
      data: {
        framework: 'BANT',
        questionCategory: 'Problema',
        segment: 'Logística',
      },
    });
  });

  it('só-invisível/inválido em tenant/id/campo máquina é 400 sem consultar nem gravar', async () => {
    const objections = new PrismaObjectionMatrixRepository();
    const qualifications = new PrismaQualificationMatrixRepository();

    await expect(objections.findAllWithFilters('\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(objections.findById('org-1', '\u200b')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      objections.create('org-1', {
        brand: 'geral',
        segment: '\u200b\ufeff',
        persona: 'Gerente',
        objectionTitle: 'Preço alto',
        objectionText: 'Está caro.',
        responseScript: 'Entendo.',
        keyDifferentiator: 'Suporte.',
      } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      qualifications.update('org-1', 'item-1', { framework: 'ＸＹＺ' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(prismaMock.objectionMatrixItem.findMany).not.toHaveBeenCalled();
    expect(prismaMock.objectionMatrixItem.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.objectionMatrixItem.create).not.toHaveBeenCalled();
    expect(prismaMock.qualificationMatrixItem.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.qualificationMatrixItem.update).not.toHaveBeenCalled();
  });
});

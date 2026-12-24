import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regressão de um bug P1 real: o Prisma Client devolve/exige a CHAVE do enum CompanyStatus
 * ("Em_analise"), não o valor mapeado via @map exibido na UI/validado pelo Zod ("Em análise") —
 * já corrigido para Company aninhada em Lead (PrismaLeadRepository), mas nunca aplicado aqui, no
 * CRUD direto de Company usado pela tela Empresas.
 */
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

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCompanyRepository — conversão de status "Em análise"', () => {
  it('create: converte "Em análise" (validado pelo Zod) para a chave do enum Prisma antes de gravar, e devolve o valor exibido', async () => {
    prismaMock.company.create.mockResolvedValue({ id: 'c1', status: 'Em_analise' });
    const repo = new PrismaCompanyRepository();

    const result = await repo.create('org-1', {
      status: 'Em análise',
      tradeName: 'Empresa Teste',
    } as never);

    expect(prismaMock.company.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'Em_analise' }),
    });
    expect(result.status).toBe('Em análise');
  });

  it('findById: converte a chave crua do Prisma ("Em_analise") de volta para "Em análise" na leitura', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c1', status: 'Em_analise' });
    const repo = new PrismaCompanyRepository();

    const result = await repo.findById('org-1', 'c1');

    expect(result?.status).toBe('Em análise');
  });

  it('findAllWithFilters: converte o status de cada item da lista', async () => {
    prismaMock.$transaction.mockResolvedValue([[{ id: 'c1', status: 'Em_analise' }], 1]);
    const repo = new PrismaCompanyRepository();

    const result = await repo.findAllWithFilters('org-1');

    expect(result.data[0]?.status).toBe('Em análise');
  });

  it('update: converte "Em análise" para a chave do Prisma antes de atualizar', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c1', status: 'Ativo' });
    prismaMock.company.update.mockResolvedValue({ id: 'c1', status: 'Em_analise' });
    const repo = new PrismaCompanyRepository();

    const result = await repo.update('org-1', 'c1', { status: 'Em análise' } as never);

    expect(prismaMock.company.update).toHaveBeenCalledWith({
      where: { id: 'c1', organizationId: 'org-1' },
      data: expect.objectContaining({ status: 'Em_analise' }),
    });
    expect(result.status).toBe('Em análise');
  });

  it('status "Ativo"/"Inativo" (sem divergência de @map) continua funcionando normalmente', async () => {
    prismaMock.company.create.mockResolvedValue({ id: 'c2', status: 'Ativo' });
    const repo = new PrismaCompanyRepository();

    const result = await repo.create('org-1', { status: 'Ativo' } as never);

    expect(prismaMock.company.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'Ativo' }),
    });
    expect(result.status).toBe('Ativo');
  });
});
describe('PrismaCompanyRepository — mass assignment de tenant (FIX-LEADS-TENANT-2)', () => {
  it('update: payload com organizationId/id/deletedAt é ignorado, where segue no tenant', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c1', organizationId: 'org-1' });
    prismaMock.company.update.mockResolvedValue({ id: 'c1', status: 'Ativo' });
    const repo = new PrismaCompanyRepository();

    await repo.update('org-1', 'c1', {
      tradeName: 'Novo Nome',
      organizationId: 'org-2',
      id: 'c-outro',
      deletedAt: new Date(),
    } as never);

    const call = prismaMock.company.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'c1', organizationId: 'org-1' });
    expect(call.data.organizationId).toBeUndefined();
    expect(call.data.id).toBeUndefined();
    expect(call.data.deletedAt).toBeUndefined();
    expect(call.data.tradeName).toBe('Novo Nome');
  });
});

describe('PrismaCompanyRepository — conflito de CNPJ é 409 (FIX-COMPANY-CNPJ)', () => {
  const p2002 = { code: 'P2002', meta: { target: ['organizationId', 'cnpj'] } };

  it('create: P2002 de CNPJ vira AppError 409', async () => {
    prismaMock.company.create.mockRejectedValue(p2002);
    const repo = new PrismaCompanyRepository();

    await expect(
      repo.create('org-1', { cnpj: '12.345.678/0001-99' } as never),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('CNPJ') });
  });

  it('update: P2002 de CNPJ vira AppError 409 (antes vazava erro cru)', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'c1', status: 'Ativa' });
    prismaMock.company.update.mockRejectedValue(p2002);
    const repo = new PrismaCompanyRepository();

    await expect(
      repo.update('org-1', 'c1', { cnpj: '12.345.678/0001-99' } as never),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('CNPJ') });
  });
});

describe('PrismaCompanyRepository — busca com bordas/caixa (FIX-LEADS-21)', () => {
  it('query com bordas e e-mail maiúsculo casa pelo termo aparado e caixa normalizada', async () => {
    prismaMock.$transaction.mockResolvedValue([[], 0]);
    const repo = new PrismaCompanyRepository();

    await repo.findAllWithFilters('org-1', '  Contato@Acme.com  ', 1, 20);

    const where = prismaMock.company.findMany.mock.calls[0]?.[0]?.where;
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { tradeName: { contains: 'Contato@Acme.com', mode: 'insensitive' } },
        { emails: { hasSome: ['Contato@Acme.com', 'contato@acme.com'] } },
        { phones: { hasSome: ['Contato@Acme.com'] } },
      ]),
    );
  });

  it('query só-espaços lista sem filtro, como busca vazia', async () => {
    prismaMock.$transaction.mockResolvedValue([[], 0]);
    const repo = new PrismaCompanyRepository();

    await repo.findAllWithFilters('org-1', '   ', 1, 20);

    expect(prismaMock.company.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } }),
    );
  });
});

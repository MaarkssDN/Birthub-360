import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regressão do DEBT-0018 (auditoria 2026-11-18, CRM-04): `contactSchema.companyId` é `z.string()`
 * puro e o repositório gravava o vínculo sem conferir se a empresa pertence ao tenant — um id de
 * empresa de outra organização criava contato cross-tenant. Agora create/update validam a FK com
 * `company.findFirst` escopado por `organizationId` (mesmo padrão de
 * `assertLeadRelationsInTenant` em PrismaLeadRepository).
 */
const prismaMock = {
  company: {
    findFirst: vi.fn(),
  },
  contact: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
};

vi.mock('../../../../lib/prisma', () => ({
  prisma: prismaMock,
  // findAllWithFilters roda em runInTransaction: o mock executa o callback com um tx
  // que delega aos mesmos mocks de model.
  runInTransaction: vi.fn((fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock)),
}));

const { PrismaContactRepository } = await import('../PrismaContactRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaContactRepository — validação de tenant de companyId (DEBT-0018)', () => {
  it('create: rejeita companyId de outra organização com 400 e não grava', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);
    const repo = new PrismaContactRepository();

    await expect(
      repo.create('org-1', { name: 'Fulano', companyId: 'company-de-outra-org' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
  });

  it('create: companyId vazio ("") é rejeitado com 400 na borda — antes violava a FK (500)', async () => {
    const repo = new PrismaContactRepository();

    await expect(
      repo.create('org-1', { name: 'Fulano', companyId: '' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    // FIX-LEADS-49: id vazio/só-invisível não consulta empresa fantasma.
    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
  });

  it('create: grava quando a empresa pertence ao tenant', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.create.mockResolvedValue({ id: 'ct1', companyId: 'company-1' });
    const repo = new PrismaContactRepository();

    await repo.create('org-1', { name: 'Fulano', companyId: 'company-1' } as never);

    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'company-1', organizationId: 'org-1', deletedAt: null },
      select: { id: true },
    });
    expect(prismaMock.contact.create).toHaveBeenCalled();
  });

  it('update: rejeita troca para companyId de outra organização (400, referência inválida no body)', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.company.findFirst.mockResolvedValue(null);
    const repo = new PrismaContactRepository();

    await expect(
      repo.update('org-1', 'ct1', { companyId: 'company-alheia' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.contact.update).not.toHaveBeenCalled();
  });

  it('update: não valida companyId quando o payload não toca o campo (update parcial)', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct1' });
    const repo = new PrismaContactRepository();

    await repo.update('org-1', 'ct1', { name: 'Novo Nome' } as never);

    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.update).toHaveBeenCalled();
  });

  it('update: aceita limpar o vínculo (companyId null) sem consultar empresa', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct1', companyId: null });
    const repo = new PrismaContactRepository();

    await repo.update('org-1', 'ct1', { companyId: null } as never);

    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.update).toHaveBeenCalled();
  });
});

describe('PrismaContactRepository — escrita autocontida no tenant (FIX-LEADS-TENANT-2)', () => {
  it('update: where inclui organizationId e payload não transfere tenant nem força soft-delete', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct1' });
    const repo = new PrismaContactRepository();

    await repo.update('org-1', 'ct1', {
      name: 'Novo',
      organizationId: 'org-2',
      deletedAt: new Date(),
    } as never);

    const call = prismaMock.contact.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'ct1', organizationId: 'org-1' });
    expect(call.data.organizationId).toBeUndefined();
    expect(call.data.deletedAt).toBeUndefined();
    expect(call.data.id).toBeUndefined();
  });

  it('delete: where inclui organizationId (antes só {id})', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.delete = vi.fn().mockResolvedValue({ id: 'ct1' });
    const repo = new PrismaContactRepository();

    await repo.delete('org-1', 'ct1');

    expect(prismaMock.contact.delete).toHaveBeenCalledWith({
      where: { id: 'ct1', organizationId: 'org-1' },
    });
  });
});

describe('PrismaContactRepository.findAllWithFilters — ordenação server-side (Onda 0B)', () => {
  function primeList() {
    prismaMock.contact.findMany.mockResolvedValue([]);
    prismaMock.contact.count.mockResolvedValue(0);
  }

  it('sem sort: mantém o default atual (createdAt desc) com desempate por id e tenancy', async () => {
    primeList();
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('org-1', undefined, 1, 20);

    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1' },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('sort válido da allowlist vira orderBy com desempate estável', async () => {
    primeList();
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('org-1', undefined, 2, 20, {
      field: 'name',
      direction: 'asc',
    });

    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1' },
        skip: 20,
        take: 20,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('sort fora da allowlist (runtime) cai no default, sem interpolar entrada', async () => {
    primeList();
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('org-1', undefined, 1, 20, {
      field: 'email',
      direction: 'asc',
    } as never);

    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
    );
  });

  it('direção inválida (runtime) cai no default', async () => {
    primeList();
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('org-1', undefined, 1, 20, {
      field: 'seniority',
      direction: 'sideways',
    } as never);

    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
    );
  });
});

describe('PrismaContactRepository — nulos de seniority sempre no fim (R2 do G4)', () => {
  it.each(['asc', 'desc'] as const)(
    'seniority %s usa nulls last (Postgres poria nulos no topo em desc)',
    async (direction) => {
      prismaMock.contact.findMany.mockResolvedValue([]);
      prismaMock.contact.count.mockResolvedValue(0);
      const repo = new PrismaContactRepository();

      await repo.findAllWithFilters('org-1', undefined, 1, 20, {
        field: 'seniority',
        direction,
      });

      expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ seniority: { sort: direction, nulls: 'last' } }, { id: 'asc' }],
        }),
      );
    },
  );
});

describe('PrismaContactRepository — limpar birthDate no update (FIX-LEADS-20)', () => {
  it("birthDate '' (sem data no schema) limpa com null, sem '' cru ao Prisma", async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct1', birthDate: null });
    const repo = new PrismaContactRepository();

    await repo.update('org-1', 'ct1', { birthDate: '' } as never);

    expect(prismaMock.contact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ct1', organizationId: 'org-1' },
        data: expect.objectContaining({ birthDate: null }),
      }),
    );
  });

  it('birthDate ausente não toca o valor gravado; data válida vira Date', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct1', organizationId: 'org-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'ct1' });
    const repo = new PrismaContactRepository();

    await repo.update('org-1', 'ct1', { name: 'Novo nome' } as never);
    expect(prismaMock.contact.update.mock.calls[0][0].data).not.toHaveProperty('birthDate');

    await repo.update('org-1', 'ct1', { birthDate: '1990-05-10' } as never);
    expect(prismaMock.contact.update.mock.calls[1][0].data.birthDate).toEqual(
      new Date('1990-05-10'),
    );
  });
});

describe('PrismaContactRepository — busca com bordas (FIX-LEADS-21)', () => {
  it('query com bordas casa pelo termo aparado; só-espaços lista sem filtro', async () => {
    prismaMock.contact.findMany.mockResolvedValue([]);
    prismaMock.contact.count.mockResolvedValue(0);
    const repo = new PrismaContactRepository();

    await repo.findAllWithFilters('org-1', '  Ana  ', 1, 20);
    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ name: { contains: 'Ana', mode: 'insensitive' } }]),
        }),
      }),
    );

    await repo.findAllWithFilters('org-1', '   ', 1, 20);
    expect(prismaMock.contact.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } }),
    );
  });
});

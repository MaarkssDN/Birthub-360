import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-TENANT-8 + Samuel 114/Noemi 116: tenant/soft-delete no ContactService. */
const prismaMock = {
  contact: {
    findFirst: vi.fn(),
    update: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
  company: { findFirst: vi.fn() },
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
};
const runInTransactionMock = vi.fn(async (fn: () => Promise<unknown>) => fn());
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: runInTransactionMock,
}));
vi.mock('../../../prospecting/services/enrichment.service.js', () => ({
  enrichCompany: vi.fn(),
}));

const { ContactService } = await import('../contact.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('ContactService.update — tenant', () => {
  it('descarta organizationId/deletedAt do payload e exige contato não soft-deletado', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    prismaMock.contact.update.mockResolvedValue({ id: 'contact-1' });
    const service = new ContactService();

    await service.update('org-1', 'contact-1', {
      name: 'Novo nome',
      organizationId: 'org-2',
      deletedAt: new Date(),
    } as never);

    expect(runInTransactionMock).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'org-1',
    });
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
    });
    const call = prismaMock.contact.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'contact-1', organizationId: 'org-1', deletedAt: null });
    expect(call.data.organizationId).toBeUndefined();
    expect(call.data.deletedAt).toBeUndefined();
    expect(call.data.id).toBeUndefined();
  });

  it('update com company de outro tenant/soft-deletada -> 404 sem escrita', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    prismaMock.company.findFirst.mockResolvedValue(null);
    const service = new ContactService();
    await expect(
      service.update('org-1', 'contact-1', { companyId: 'company-b' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith({
      where: { id: 'company-b', organizationId: 'org-1', deletedAt: null },
    });
    expect(prismaMock.contact.update).not.toHaveBeenCalled();
  });
});

describe('ContactService.create — tenant', () => {
  it('create com company cross-tenant/soft-deletada -> 404 sem escrita', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);
    const service = new ContactService();
    await expect(
      service.create('org-1', { name: 'Ana', companyId: 'company-b' } as never),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
  });
});

describe('ContactService.delete/enrich/findAll — soft-delete explícito', () => {
  it('delete exige deletedAt null nos dois where', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    prismaMock.contact.delete.mockResolvedValue({ id: 'contact-1' });
    const service = new ContactService();
    await service.delete('org-1', 'contact-1');
    expect(prismaMock.contact.delete).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
    });
  });

  it('enrich sobre soft-deletado -> 404 antes de efeito externo', async () => {
    prismaMock.contact.findFirst.mockResolvedValue(null);
    const service = new ContactService();
    await expect(service.enrich('org-1', 'contact-1')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
    });
  });

  it('findAll filtra deletedAt null em data e total', async () => {
    prismaMock.contact.findMany.mockResolvedValue([]);
    prismaMock.contact.count.mockResolvedValue(0);
    const service = new ContactService();
    await service.findAll('org-1');
    expect(prismaMock.contact.findMany.mock.calls[0][0].where).toEqual({
      organizationId: 'org-1',
      deletedAt: null,
    });
    expect(prismaMock.contact.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', deletedAt: null },
    });
  });
});

describe('ContactService — caminhos de sucesso e negativos restantes', () => {
  it('create com company válida do tenant cria dentro da transação', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.create.mockResolvedValue({ id: 'contact-1', companyId: 'company-1' });
    const service = new ContactService();
    const result = await service.create('org-1', {
      name: 'Ana',
      companyId: 'company-1',
      birthDate: '1990-01-01',
    } as never);
    expect(result).toEqual({ id: 'contact-1', companyId: 'company-1' });
    const call = prismaMock.contact.create.mock.calls[0][0];
    expect(call.data.company).toEqual({ connect: { id: 'company-1' } });
    expect(call.data.organization).toEqual({ connect: { id: 'org-1' } });
    expect(call.data.birthDate).toEqual(new Date('1990-01-01'));
  });

  it('update com company válida troca o vínculo', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-2' });
    prismaMock.contact.update.mockResolvedValue({ id: 'contact-1', companyId: 'company-2' });
    const service = new ContactService();
    await service.update('org-1', 'contact-1', { companyId: 'company-2', birthDate: '' } as never);
    const call = prismaMock.contact.update.mock.calls[0][0];
    expect(call.data.company).toEqual({ connect: { id: 'company-2' } });
    expect(call.data.birthDate).toBeNull();
  });

  it('update com birthDate inválida -> 422 sem escrita', async () => {
    const service = new ContactService();
    await expect(
      service.update('org-1', 'contact-1', { birthDate: 'não-é-data' } as never),
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(prismaMock.contact.update).not.toHaveBeenCalled();
  });

  it('update/delete de contato inexistente ou de outro tenant -> 404', async () => {
    prismaMock.contact.findFirst.mockResolvedValue(null);
    const service = new ContactService();
    await expect(service.update('org-1', 'contact-x', { name: 'X' })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.delete('org-1', 'contact-x')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prismaMock.contact.delete).not.toHaveBeenCalled();
  });

  it('findById filtra tenant e soft-delete', async () => {
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1' });
    const service = new ContactService();
    await service.findById('org-1', 'contact-1');
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
      include: { company: true, leads: true },
    });
  });
});

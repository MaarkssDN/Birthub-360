import { describe, it, expect, vi, beforeEach } from 'vitest';
import { contactService } from '@/features/contacts/services/contact.service';
import { prisma } from '@/lib/prisma';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    company: {
      findFirst: vi.fn(),
    },
    contact: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

describe('ContactService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockContact = {
    id: '1',
    name: 'John Doe',
    companyId: 'comp-1',
    status: 'Ativo',
  };

  it('should create a contact', async () => {
    const input = { name: 'John Doe', companyId: 'comp-1' };
    vi.mocked(prisma.contact.create).mockResolvedValue({
      id: '1',
      ...input,
      status: 'Ativo',
    } as never);
    vi.mocked(prisma.company.findFirst).mockResolvedValue({ id: 'comp-1' } as never);
    const result = await contactService.create('test-org-id', input as any);
    expect(prisma.contact.create).toHaveBeenCalled();
    expect(result.id).toBe('1');
  });

  it('should update a contact', async () => {
    vi.mocked(prisma.contact.update).mockResolvedValue({ ...mockContact, name: 'Jane' } as never);
    vi.mocked(prisma.contact.findFirst).mockResolvedValue(mockContact as never);
    const result = await contactService.update('test-org-id', '1', { name: 'Jane' });
    expect(prisma.contact.update).toHaveBeenCalled();
    expect(result.name).toBe('Jane');
  });

  it('should delete a contact', async () => {
    vi.mocked(prisma.contact.delete).mockResolvedValue(mockContact as never);
    vi.mocked(prisma.contact.findFirst).mockResolvedValue(mockContact as never);
    await contactService.delete('test-org-id', '1');
    expect(prisma.contact.delete).toHaveBeenCalledWith({
      where: { id: '1', organizationId: 'test-org-id' },
    });
  });
});

describe('ContactService — validação de tenant de companyId (DEBT-0018)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('create: rejeita companyId de outra organização com 400 e não grava', async () => {
    vi.mocked(prisma.company.findFirst).mockResolvedValue(null as never);
    await expect(
      contactService.create('test-org-id', { name: 'John Doe', companyId: 'comp-alheia' } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.contact.create).not.toHaveBeenCalled();
  });

  it('update: rejeita troca para companyId de outra organização com 400 e não grava', async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue({ id: '1' } as never);
    vi.mocked(prisma.company.findFirst).mockResolvedValue(null as never);
    await expect(
      contactService.update('test-org-id', '1', { companyId: 'comp-alheia' } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.contact.update).not.toHaveBeenCalled();
  });

  it('update: não valida companyId quando o payload não toca o campo', async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue({ id: '1' } as never);
    vi.mocked(prisma.contact.update).mockResolvedValue({ id: '1', name: 'Jane' } as never);
    await contactService.update('test-org-id', '1', { name: 'Jane' });
    expect(prisma.company.findFirst).not.toHaveBeenCalled();
    expect(prisma.contact.update).toHaveBeenCalled();
  });
});

describe('ContactService.enrich — erros de contrato', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('contato inexistente rejeita 404', async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue(null as never);
    await expect(contactService.enrich('test-org-id', 'x')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('contato sem empresa vinculada rejeita 422 (não 500)', async () => {
    vi.mocked(prisma.contact.findFirst).mockResolvedValue({ id: '1', companyId: null } as never);
    await expect(contactService.enrich('test-org-id', '1')).rejects.toMatchObject({ statusCode: 422 });
  });
});

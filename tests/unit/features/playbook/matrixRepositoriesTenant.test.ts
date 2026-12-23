import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
    objectionMatrixItem: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => ({ id: 'item-1', organizationId: 'org-1' })),
      update: vi.fn(async () => ({ id: 'item-1' })),
      delete: vi.fn(async () => ({ id: 'item-1' })),
    },
    qualificationMatrixItem: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => ({ id: 'item-1', organizationId: 'org-1' })),
      update: vi.fn(async () => ({ id: 'item-1' })),
      delete: vi.fn(async () => ({ id: 'item-1' })),
    },
  },
}));

import { prisma } from '@/lib/prisma';
import { PrismaObjectionMatrixRepository } from '@/features/playbook/objection-matrix/infra/PrismaObjectionMatrixRepository';
import { PrismaQualificationMatrixRepository } from '@/features/playbook/qualification-matrix/infra/PrismaQualificationMatrixRepository';

const objection = prisma.objectionMatrixItem as unknown as Record<string, ReturnType<typeof vi.fn>>;
const qualification = prisma.qualificationMatrixItem as unknown as Record<
  string,
  ReturnType<typeof vi.fn>
>;

describe('repositórios de matriz do playbook — tenant e paginação (2ª frente)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('update descarta id/organizationId do payload e amarra a escrita ao tenant', async () => {
    await new PrismaObjectionMatrixRepository().update('org-1', 'item-1', {
      id: 'outro-id',
      organizationId: 'org-2',
      segment: 'SMB',
    } as never);
    await new PrismaQualificationMatrixRepository().update('org-1', 'item-1', {
      id: 'outro-id',
      organizationId: 'org-2',
      segment: 'SMB',
    } as never);

    for (const model of [objection, qualification]) {
      expect(model.update).toHaveBeenCalledWith({
        where: { id: 'item-1', organizationId: 'org-1' },
        data: { segment: 'SMB' },
      });
    }
  });

  it('delete amarra a exclusão ao tenant', async () => {
    await new PrismaObjectionMatrixRepository().delete('org-1', 'item-1');
    await new PrismaQualificationMatrixRepository().delete('org-1', 'item-1');

    for (const model of [objection, qualification]) {
      expect(model.delete).toHaveBeenCalledWith({
        where: { id: 'item-1', organizationId: 'org-1' },
      });
    }
  });

  it('paginação inválida chamada direto no repositório não vira skip/take inválido', async () => {
    const result = await new PrismaObjectionMatrixRepository().findAllWithFilters(
      'org-1',
      undefined,
      -3,
      999_999,
    );

    expect(objection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 200 }),
    );
    expect(result.meta).toEqual({ total: 0, page: 1, limit: 200, totalPages: 0 });
  });
});

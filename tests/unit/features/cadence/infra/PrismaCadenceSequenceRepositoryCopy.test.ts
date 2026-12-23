import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    cadenceSequence: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/prisma';
import { PrismaCadenceSequenceRepository } from '@/features/cadence/infra/PrismaCadenceSequenceRepository';

type Mocked<T> = { [K in keyof T]: ReturnType<typeof vi.fn> };
const mockedPrisma = prisma as unknown as {
  cadenceSequence: Mocked<{ findFirst: unknown; update: unknown }>;
};

const repo = new PrismaCadenceSequenceRepository();
const ORG = 'org-1';
const row = {
  id: 'seq-1',
  organizationId: ORG,
  name: 'Sequência',
  description: null,
  touches: [],
  active: true,
  createdBy: null,
  createdAt: new Date('2026-12-22T00:00:00Z'),
  updatedAt: new Date('2026-12-22T00:00:00Z'),
  deletedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCadenceSequenceRepository — artefato de cópia (FIX-CADENCIAS-57)', () => {
  it('findById em variante consulta a forma limpa e devolve ids limpos', async () => {
    mockedPrisma.cadenceSequence.findFirst.mockResolvedValue({
      ...row,
      id: 'ｓｅｑ-1',
      organizationId: 'ｏｒｇ-1',
    });

    const result = await repo.findById('ｏｒｇ\u200b-1', 'ｓｅｑ-1');

    expect(mockedPrisma.cadenceSequence.findFirst).toHaveBeenCalledWith({
      where: { id: 'seq-1', organizationId: ORG, deletedAt: null },
    });
    expect(result?.id).toBe('seq-1');
    expect(result?.organizationId).toBe(ORG);
  });

  it('findById só-invisível devolve null sem consultar tenant fantasma', async () => {
    const result = await repo.findById('\u200b\uFEFF', 'seq-1');
    const result2 = await repo.findById(ORG, '\u200b');

    expect(result).toBeNull();
    expect(result2).toBeNull();
    expect(mockedPrisma.cadenceSequence.findFirst).not.toHaveBeenCalled();
  });

  it('setActive em variante confere posse e atualiza a forma limpa', async () => {
    mockedPrisma.cadenceSequence.findFirst.mockResolvedValue(row);
    mockedPrisma.cadenceSequence.update.mockResolvedValue({ ...row, active: false });

    const result = await repo.setActive('ｏｒｇ-1', 'ｓｅｑ\u200b-1', false);

    expect(mockedPrisma.cadenceSequence.findFirst).toHaveBeenCalledWith({
      where: { id: 'seq-1', organizationId: ORG, deletedAt: null },
    });
    expect(mockedPrisma.cadenceSequence.update).toHaveBeenCalledWith({
      where: { id: 'seq-1' },
      data: { active: false },
    });
    expect(result.active).toBe(false);
  });

  it('setActive de outra organização (ou só-invisível) falha sem atualizar nada', async () => {
    mockedPrisma.cadenceSequence.findFirst.mockResolvedValue(null);

    await expect(repo.setActive('org-outra', 'seq-1', false)).rejects.toThrow(/seq-1/);
    await expect(repo.setActive('\u200b', 'seq-1', false)).rejects.toThrow();

    expect(mockedPrisma.cadenceSequence.update).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  executeRaw: vi.fn(),
  queryRaw: vi.fn(),
  generateEmbedding: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: { company: { findFirst: mocks.findFirst, updateMany: mocks.updateMany } },
  withRlsContext: (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ $executeRaw: mocks.executeRaw, $queryRaw: mocks.queryRaw }),
}));
vi.mock('../../../../lib/ai/gateway.js', () => ({
  generateEmbedding: mocks.generateEmbedding,
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { error: vi.fn() },
}));

import { computeLookalikeScore } from '../lookalike-scoring.service.js';

const company = {
  id: 'c1',
  organizationId: 'org-1',
  tradeName: 'Acme',
  segment: 'Transporte',
  cnae: '4930',
  city: 'São Paulo',
  state: 'SP',
  size: 'Média',
  employeeCount: 40,
  technologies: [],
  keywords: [],
};

describe('computeLookalikeScore — tenant, determinismo e falso sucesso', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockResolvedValue(company);
    mocks.generateEmbedding.mockResolvedValue([0.1, 0.2]);
    mocks.executeRaw.mockResolvedValue(1);
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });

  it('tenant vazio retorna null sem tocar o banco', async () => {
    await expect(computeLookalikeScore('c1', '   ')).resolves.toBeNull();
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it('embedding não gravado (0 linhas) não pontua sobre embedding antigo', async () => {
    mocks.executeRaw.mockResolvedValue(0);
    await expect(computeLookalikeScore('c1', 'org-1')).resolves.toBeNull();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('embedding inválido retorna null sem gravar', async () => {
    mocks.generateEmbedding.mockResolvedValue([Number.NaN]);
    await expect(computeLookalikeScore('c1', 'org-1')).resolves.toBeNull();
    expect(mocks.executeRaw).not.toHaveBeenCalled();
  });

  it('desempate determinístico por id e gravação filtrada por tenant', async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ profileEmbedding: '[0.1,0.2]' }])
      .mockResolvedValueOnce([
        { id: 'c9', tradeName: 'Nove', similarity: 0.8 },
        { id: 'c2', tradeName: 'Dois', similarity: 0.8 },
        { id: 'c5', tradeName: 'Cinco', similarity: 0.9 },
      ]);
    const result = await computeLookalikeScore('c1', 'org-1');
    expect(result?.matches.map((m) => m.companyId)).toEqual(['c5', 'c2', 'c9']);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1', organizationId: 'org-1' } }),
    );
  });

  it('similaridades não finitas são descartadas (sem score NaN)', async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ profileEmbedding: '[0.1,0.2]' }])
      .mockResolvedValueOnce([
        { id: 'c2', tradeName: 'Dois', similarity: Number.NaN },
        { id: 'c5', tradeName: 'Cinco', similarity: 0.9 },
        { id: 'c9', tradeName: 'Nove', similarity: 0.8 },
      ]);
    await expect(computeLookalikeScore('c1', 'org-1')).resolves.toBeNull();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});

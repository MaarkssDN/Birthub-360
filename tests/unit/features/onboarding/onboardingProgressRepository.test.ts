/**
 * B2-17 — repositório Prisma do progresso de onboarding + parser defensivo.
 * Prisma mockado: nenhum banco real. Cobre get/transact(create/update/no-op)/
 * delete e parseStoredProgress com registro válido, corrompido e futuro.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findFirstMock = vi.fn();
const deleteManyMock = vi.fn();
const txFindFirstMock = vi.fn();
const txUpdateMock = vi.fn();
const txCreateMock = vi.fn();
const runInTransactionMock = vi.fn(
  async (fn: (tx: unknown) => Promise<unknown>, _opts: unknown) =>
    fn({
      setting: {
        findFirst: (...args: unknown[]) => txFindFirstMock(...args),
        update: (...args: unknown[]) => txUpdateMock(...args),
        create: (...args: unknown[]) => txCreateMock(...args),
      },
    }),
);

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    setting: {
      findFirst: (...args: unknown[]) => findFirstMock(...args),
      deleteMany: (...args: unknown[]) => deleteManyMock(...args),
    },
  },
  runInTransaction: (...args: [never, never]) => runInTransactionMock(...args),
}));

const { PrismaOnboardingProgressRepository, ONBOARDING_PROGRESS_KEY } = await import(
  '../../../../src/features/onboarding/progress/PrismaOnboardingProgressRepository.js'
);
const { emptyProgressState, parseStoredProgress } = await import(
  '../../../../src/features/onboarding/progress/onboardingProgress.schema.js'
);

const stored = {
  schemaVersion: 1,
  version: 3,
  updatedAt: '2026-12-20T00:00:00.000Z',
  migratedAt: null,
  flows: {
    firstSteps: { completedIds: ['a'], dismissed: true },
    checklist: { completedIds: [] },
    tour: { seen: true, currentStep: 2 },
  },
};

describe('PrismaOnboardingProgressRepository (mock)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('get sem registro retorna null e filtra org+user+key', async () => {
    findFirstMock.mockResolvedValue(null);
    const repo = new PrismaOnboardingProgressRepository();
    await expect(repo.get('org-1', 'user-a')).resolves.toBeNull();
    expect(findFirstMock).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: 'user-a', key: ONBOARDING_PROGRESS_KEY },
    });
  });

  it('get com registro válido devolve o estado parseado', async () => {
    findFirstMock.mockResolvedValue({ id: 's1', value: stored });
    const repo = new PrismaOnboardingProgressRepository();
    await expect(repo.get('org-1', 'user-a')).resolves.toEqual(stored);
  });

  it('transact sem registro cria Setting isGlobal=false dentro da transação do tenant', async () => {
    txFindFirstMock.mockResolvedValue(null);
    txCreateMock.mockResolvedValue({ id: 's2' });
    const repo = new PrismaOnboardingProgressRepository();
    const next = { ...emptyProgressState(), version: 1 };
    const result = await repo.transact('org-1', 'user-a', (current) => {
      expect(current).toBeNull();
      return { next, result: 'created' };
    });
    expect(result).toBe('created');
    expect(runInTransactionMock).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'org-1',
    });
    expect(txCreateMock).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-1',
        userId: 'user-a',
        key: ONBOARDING_PROGRESS_KEY,
        value: next,
        isGlobal: false,
      },
    });
    expect(txUpdateMock).not.toHaveBeenCalled();
  });

  it('transact com registro atualiza pelo id e entrega o estado atual ao updater', async () => {
    txFindFirstMock.mockResolvedValue({ id: 's1', value: stored });
    txUpdateMock.mockResolvedValue({ id: 's1' });
    const repo = new PrismaOnboardingProgressRepository();
    const next = { ...stored, version: 4 };
    await repo.transact('org-1', 'user-a', (current) => {
      expect(current).toEqual(stored);
      return { next, result: null };
    });
    expect(txUpdateMock).toHaveBeenCalledWith({ where: { id: 's1' }, data: { value: next } });
    expect(txCreateMock).not.toHaveBeenCalled();
  });

  it('transact com next=null não escreve (retry idempotente/conflito)', async () => {
    txFindFirstMock.mockResolvedValue({ id: 's1', value: stored });
    const repo = new PrismaOnboardingProgressRepository();
    await expect(
      repo.transact('org-1', 'user-a', () => ({ next: null, result: 'noop' })),
    ).resolves.toBe('noop');
    expect(txUpdateMock).not.toHaveBeenCalled();
    expect(txCreateMock).not.toHaveBeenCalled();
  });

  it('delete apaga só org+user+key', async () => {
    deleteManyMock.mockResolvedValue({ count: 1 });
    const repo = new PrismaOnboardingProgressRepository();
    await repo.delete('org-1', 'user-a');
    expect(deleteManyMock).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: 'user-a', key: ONBOARDING_PROGRESS_KEY },
    });
  });
});

describe('parseStoredProgress defensivo', () => {
  it('não-objeto/array/null volta ao estado vazio', () => {
    for (const value of [null, undefined, 'x', 42, [stored]]) {
      expect(parseStoredProgress(value)).toEqual(emptyProgressState());
    }
  });

  it('flows corrompidos preservam versão numérica positiva (sem 409 eterno)', () => {
    const parsed = parseStoredProgress({ version: 7, flows: { tour: 'quebrado' } });
    expect(parsed.version).toBe(7);
    expect(parsed.flows).toEqual(emptyProgressState().flows);
  });

  it('flows corrompidos sem versão válida voltam a 0', () => {
    for (const version of [-1, 1.5, '3', undefined]) {
      expect(parseStoredProgress({ version, flows: null }).version).toBe(0);
    }
  });

  it('registro válido com campos extras de tipo errado normaliza updatedAt/migratedAt/version', () => {
    const parsed = parseStoredProgress({
      version: 'x',
      updatedAt: 123,
      migratedAt: {},
      flows: stored.flows,
    });
    expect(parsed).toEqual({
      schemaVersion: 1,
      version: 0,
      updatedAt: null,
      migratedAt: null,
      flows: stored.flows,
    });
  });
});

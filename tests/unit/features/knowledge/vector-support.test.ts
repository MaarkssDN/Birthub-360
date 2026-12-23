import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRaw = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { $queryRaw: (...args: unknown[]) => queryRaw(...args) },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { hasVectorSupport, resetVectorSupportCache } =
  await import('../../../../src/features/knowledge/vector-support.js');

beforeEach(() => {
  vi.clearAllMocks();
  resetVectorSupportCache();
});

describe('hasVectorSupport', () => {
  it('não memoriza falso transitório e exige vector(768)', async () => {
    queryRaw
      .mockResolvedValueOnce([{ present: true, column_type: 'text' }])
      .mockResolvedValueOnce([{ present: true, column_type: 'vector(768)' }]);

    await expect(hasVectorSupport()).resolves.toBe(false);
    await expect(hasVectorSupport()).resolves.toBe(true);
    await expect(hasVectorSupport()).resolves.toBe(true);
    expect(queryRaw).toHaveBeenCalledTimes(2);
  });
});

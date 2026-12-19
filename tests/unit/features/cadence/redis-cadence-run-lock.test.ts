import { beforeEach, describe, expect, it, vi } from 'vitest';

const acquireMock = vi.hoisted(() =>
  vi.fn(async () => ({ acquired: true, release: vi.fn(async () => undefined) })),
);
vi.mock('../../../../src/lib/queue/distributedLock.js', () => ({
  acquireDistributedLock: acquireMock,
}));

import { redisCadenceRunLock } from '../../../../src/features/cadence/infra/RedisCadenceRunLock.js';

beforeEach(() => vi.clearAllMocks());

describe('redisCadenceRunLock', () => {
  it('runId válido adquire trava namespaced por run', async () => {
    const lock = await redisCadenceRunLock.acquire('run-123');
    expect(lock.acquired).toBe(true);
    expect(acquireMock).toHaveBeenCalledWith('cadence-run:run-123', 90);
  });

  it('runId vazio/com separador é rejeitado sem adquirir trava global/colidível', async () => {
    await expect(redisCadenceRunLock.acquire('')).rejects.toThrow(/runId inválido/);
    await expect(redisCadenceRunLock.acquire('a:b')).rejects.toThrow(/runId inválido/);
    await expect(redisCadenceRunLock.acquire('*')).rejects.toThrow(/runId inválido/);
    expect(acquireMock).not.toHaveBeenCalled();
  });
});

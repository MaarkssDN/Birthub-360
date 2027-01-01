import { beforeEach, describe, expect, it, vi } from 'vitest';

const releaseMock = vi.hoisted(() => vi.fn(async () => undefined));
const renewMock = vi.hoisted(() => vi.fn(async () => true));
const acquireMock = vi.hoisted(() =>
  vi.fn(async () => ({ acquired: true, release: releaseMock, renew: renewMock })),
);
vi.mock('../../../../src/lib/queue/distributedLock.js', () => ({
  acquireDistributedLock: acquireMock,
}));

import { redisCadenceRunLock } from '../../../../src/features/cadence/infra/RedisCadenceRunLock.js';

beforeEach(() => vi.clearAllMocks());

describe('redisCadenceRunLock', () => {
  it('válido: chave tenant+run, TTL 90, renew/release preservados', async () => {
    const lock = await redisCadenceRunLock.acquire('org-1', 'run-123');
    expect(acquireMock).toHaveBeenCalledWith('cadence-run:org-1:run-123', 90);
    expect(lock.acquired).toBe(true);
    await expect(lock.renew?.(90)).resolves.toBe(true);
    await lock.release();
    expect(renewMock).toHaveBeenCalledWith(90);
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it('acquired false é repassado sem release/renew automáticos', async () => {
    acquireMock.mockResolvedValueOnce({
      acquired: false,
      release: releaseMock,
      renew: renewMock,
    });
    const lock = await redisCadenceRunLock.acquire('org-1', 'run-123');
    expect(lock.acquired).toBe(false);
    expect(releaseMock).not.toHaveBeenCalled();
    expect(renewMock).not.toHaveBeenCalled();
  });

  it.each([
    ['', 'run-1'],
    ['a:b', 'run-1'],
    ['*', 'run-1'],
    ['org/1', 'run-1'],
    ['org 1', 'run-1'],
    ['org-1', ''],
    ['org-1', 'a:b'],
    ['org-1', '*'],
    ['org-1', 'run/1'],
    ['org-1', 'run 1'],
  ])('inválido (%s, %s): rejeita sem adquirir trava', async (org, run) => {
    await expect(redisCadenceRunLock.acquire(org, run)).rejects.toThrow(/inválido/);
    expect(acquireMock).not.toHaveBeenCalled();
  });
});

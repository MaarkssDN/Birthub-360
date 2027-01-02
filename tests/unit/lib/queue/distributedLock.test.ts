import { describe, it, expect, vi, beforeEach } from 'vitest';

let redisConfiguredValue = true;
const cacheGet = vi.fn();
const cacheSet = vi.fn();
const cacheEval = vi.fn();
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisConfiguredValue;
  },
  cacheConnection: {
    get: (...args: unknown[]) => cacheGet(...args),
    set: (...args: unknown[]) => cacheSet(...args),
    eval: (...args: unknown[]) => cacheEval(...args),
  },
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}));

const { acquireDistributedLock } = await import('../../../../src/lib/queue/distributedLock.js');

beforeEach(() => {
  vi.clearAllMocks();
  redisConfiguredValue = true;
});

describe('acquireDistributedLock', () => {
  it('adquire com SET NX EX quando Redis está disponível', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    expect(lock.acquired).toBe(true);
    expect(lock.reason).toBe('acquired');
    expect(cacheSet).toHaveBeenCalledWith('k:lock', lock.runId, 'EX', 60, 'NX');
  });

  it('não adquire quando outra instância já detém a trava', async () => {
    cacheSet.mockResolvedValue(null);
    const lock = await acquireDistributedLock('k:lock', 60);
    expect(lock.acquired).toBe(false);
    expect(lock.reason).toBe('contended');
  });

  it('assume instância única somente quando Redis não está configurado', async () => {
    redisConfiguredValue = false;
    const lock = await acquireDistributedLock('k:lock', 60);
    expect(lock.acquired).toBe(true);
    expect(lock.reason).toBe('redis-disabled');
    expect(cacheSet).not.toHaveBeenCalled();
  });

  it('falha fechado quando Redis configurado fica indisponível', async () => {
    cacheSet.mockRejectedValue(new Error('ECONNREFUSED'));
    const lock = await acquireDistributedLock('k:lock', 60);
    expect(lock.acquired).toBe(false);
    expect(lock.reason).toBe('redis-unavailable');
  });

  it('release usa compare-and-delete atômico somente se ainda for o dono', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    cacheGet.mockResolvedValue(lock.runId);
    cacheEval.mockResolvedValue(1);

    await lock.release();

    expect(cacheEval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('get', KEYS[1])"),
      1,
      'k:lock',
      lock.runId,
    );
  });

  it('release delega a decisão de posse ao compare-and-delete atômico (sem GET prévio)', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    // Lua devolve 0 quando outra execução já é dona: nada é apagado.
    cacheEval.mockResolvedValue(0);

    await lock.release();
    expect(cacheGet).not.toHaveBeenCalled();
    expect(cacheEval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('get', KEYS[1])"),
      1,
      'k:lock',
      lock.runId,
    );
  });

  it('rejeita chave vazia e TTL inválido mesmo sem Redis configurado (sem falso sucesso)', async () => {
    redisConfiguredValue = false;
    await expect(acquireDistributedLock('', 60)).rejects.toThrow(/chave da trava/);
    await expect(acquireDistributedLock('   ', 60)).rejects.toThrow(/chave da trava/);
    await expect(acquireDistributedLock('k:lock', 0)).rejects.toThrow(/ttlSeconds/);
    await expect(acquireDistributedLock('k:lock', -5)).rejects.toThrow(/ttlSeconds/);
    await expect(acquireDistributedLock('k:lock', 1.5)).rejects.toThrow(/ttlSeconds/);
    expect(cacheSet).not.toHaveBeenCalled();
  });

  it('renew com TTL inválido devolve false (perda de posse), nunca true', async () => {
    redisConfiguredValue = false;
    const lock = await acquireDistributedLock('k:lock', 60);
    await expect(lock.renew(0)).resolves.toBe(false);
    await expect(lock.renew(Number.NaN)).resolves.toBe(false);
  });

  it('release é no-op sem Redis configurado', async () => {
    redisConfiguredValue = false;
    const lock = await acquireDistributedLock('k:lock', 60);
    await expect(lock.release()).resolves.toBeUndefined();
    expect(cacheGet).not.toHaveBeenCalled();
  });

  it('renew estende o TTL via compare-and-expire quando ainda é o dono', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    cacheEval.mockResolvedValue(1);

    await expect(lock.renew(60)).resolves.toBe(true);
    expect(cacheEval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('get', KEYS[1])"),
      1,
      'k:lock',
      lock.runId,
      60,
    );
  });

  it('renew devolve false (perda de posse) quando outra execução já é dona', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    cacheEval.mockResolvedValue(0);

    await expect(lock.renew(60)).resolves.toBe(false);
  });

  it('renew falha fechado (false) quando Redis fica indisponível durante a renovação', async () => {
    cacheSet.mockResolvedValue('OK');
    const lock = await acquireDistributedLock('k:lock', 60);
    cacheEval.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(lock.renew(60)).resolves.toBe(false);
  });

  it('renew é sempre true (single instance) sem Redis configurado', async () => {
    redisConfiguredValue = false;
    const lock = await acquireDistributedLock('k:lock', 60);
    await expect(lock.renew(60)).resolves.toBe(true);
    expect(cacheEval).not.toHaveBeenCalled();
  });
});

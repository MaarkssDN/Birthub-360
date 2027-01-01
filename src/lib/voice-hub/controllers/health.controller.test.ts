import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRawMock = vi.fn();

vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => queryRawMock(...args),
  },
}));

import { checkPlatformHealth, makeReadyHandler } from './health.controller.js';

function redisMock(ping: () => Promise<string>) {
  return { ping } as never;
}

describe('checkPlatformHealth — probes com teto (FIX-TIMEOUT-LLM-20261215)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ready quando banco e Redis respondem', async () => {
    queryRawMock.mockResolvedValue([{ 1: 1 }]);
    const result = await checkPlatformHealth(redisMock(async () => 'PONG'));
    expect(result).toEqual({ ready: true, checks: { database: 'ok', redis: 'ok' } });
  });

  it('not ready quando o banco falha, sem esconder o Redis saudável', async () => {
    queryRawMock.mockRejectedValue(new Error('db down'));
    const result = await checkPlatformHealth(redisMock(async () => 'PONG'));
    expect(result).toEqual({ ready: false, checks: { database: 'error', redis: 'ok' } });
  });

  it('not ready quando o Redis responde diferente de PONG', async () => {
    queryRawMock.mockResolvedValue([{ 1: 1 }]);
    const result = await checkPlatformHealth(redisMock(async () => 'NOPE'));
    expect(result).toEqual({ ready: false, checks: { database: 'ok', redis: 'error' } });
  });

  it('probe pendurado vira error dentro do teto de 2,5s', async () => {
    vi.useFakeTimers();
    try {
      queryRawMock.mockReturnValue(new Promise(() => {}));
      const pending = checkPlatformHealth(redisMock(async () => 'PONG'));
      await vi.advanceTimersByTimeAsync(2_500);
      await expect(pending).resolves.toEqual({
        ready: false,
        checks: { database: 'error', redis: 'ok' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('makeReadyHandler responde 503 not_ready quando uma dependência falha', async () => {
    queryRawMock.mockRejectedValue(new Error('db down'));
    const handler = makeReadyHandler(redisMock(async () => 'PONG'));
    const res: Record<string, unknown> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    await handler({} as never, res as never);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'not_ready' }),
    );
  });
});

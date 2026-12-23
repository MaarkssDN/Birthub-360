import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../queue/redis.js', () => ({
  cacheConnection: {
    exists: async () => 0,
    get: async () => '3',
    del: async () => 1,
    incr: async () => 4,
    expire: async () => 1,
    set: async () => 'OK',
    keys: async () => [],
  },
}));

import { callProvider } from '../circuit-breaker.js';

describe('callProvider half-open (FIX-SERVICOS-6)', () => {
  it('um único probe concorrente após o cooldown; o segundo recebe erro de circuito', async () => {
    let release!: (v: string) => void;
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    const first = callProvider('probe-test', () => gate, 0);
    await expect(callProvider('probe-test', async () => 'x', 0)).rejects.toThrow(
      /temporariamente desativado/,
    );
    release('ok');
    await expect(first).resolves.toBe('ok');
  });
});

import { describe, expect, it, vi } from 'vitest';

const storeOptions = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock('../../../src/config/env.js', () => ({
  env: { NODE_ENV: 'production' },
}));
vi.mock('../../../src/lib/queue/redis.js', () => ({
  queuesEnabled: true,
  rateLimiterConnection: { call: vi.fn() },
}));
vi.mock('../../../src/shared/middlewares/authenticateToken.js', () => ({
  authenticateToken: vi.fn(),
}));
vi.mock('rate-limit-redis', () => ({
  RedisStore: class {
    constructor(options: Record<string, unknown>) {
      storeOptions.push(options);
    }
  },
}));

import {
  rateLimitStorePrefix,
  redisStoreOrMemory,
} from '../../../src/bootstrap/rateLimiters.js';

describe('rateLimiters — prefixo Redis por limiter', () => {
  it('cada limiter tem prefixo próprio (sem contador compartilhado rl:)', () => {
    const names = [
      'api',
      'ai',
      'auth',
      'bug-report',
      'public-lead',
      'lead-capture',
      'dsr',
      'export',
      'public-booking',
    ];
    for (const name of names) redisStoreOrMemory(name);
    const prefixes = storeOptions.map((options) => options.prefix);
    expect(prefixes).toEqual(names.map((name) => `rl:${name}:`));
    expect(new Set(prefixes).size).toBe(names.length);
    expect(rateLimitStorePrefix('auth')).toBe('rl:auth:');
  });
});

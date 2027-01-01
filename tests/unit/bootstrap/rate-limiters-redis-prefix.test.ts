import { describe, expect, it, vi } from 'vitest';
const storeOptions = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../../../src/config/env.js', () => ({ env: { NODE_ENV: 'production' } }));
vi.mock('../../../src/lib/queue/redis.js', () => ({ queuesEnabled: true, rateLimiterConnection: { call: vi.fn() } }));
vi.mock('../../../src/shared/middlewares/authenticateToken.js', () => ({ authenticateToken: vi.fn() }));
vi.mock('rate-limit-redis', () => ({ RedisStore: class { constructor(options: Record<string, unknown>) { storeOptions.push(options); } } }));
import { rateLimitStorePrefix, redisStoreOrMemory } from '../../../src/bootstrap/rateLimiters.js';
describe('rateLimiters — prefixo Redis por limiter', () => {
  it('cada limiter tem prefixo próprio', () => {
    const names = ['api','ai','auth','bug-report','voice-command','public-lead','lead-capture','dsr','export','public-booking','external-crm-test'];
    for (const name of names) redisStoreOrMemory(name);
    const prefixes = storeOptions.map((o) => o.prefix);
    expect(prefixes).toEqual(names.map((n) => `rl:${n}:`));
    expect(new Set(prefixes).size).toBe(names.length);
    expect(rateLimitStorePrefix('auth')).toBe('rl:auth:');
  });
});

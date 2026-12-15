import { RedisStore } from 'rate-limit-redis';
import { describe, expect, it } from 'vitest';
import { rateLimitStorePrefix } from '../../../src/bootstrap/rateLimiters.js';

// Isolamento de contador entre limiters (Tália 25, P1): a mesma chave de
// cliente (IP/tenant) em limiters diferentes precisa virar chaves Redis
// distintas — sem prefix, api+auth incrementavam o mesmo contador.
const LIMITERS = [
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

describe('rateLimitStorePrefix', () => {
  it('gera namespace próprio por limiter', () => {
    const prefixes = LIMITERS.map(rateLimitStorePrefix);
    expect(new Set(prefixes).size).toBe(LIMITERS.length);
    expect(rateLimitStorePrefix('auth')).toBe('rl:auth:');
  });

  it('mesma chave de cliente não colide entre limiters no RedisStore', () => {
    const sendCommand = async () => 'OK';
    const api = new RedisStore({ sendCommand, prefix: rateLimitStorePrefix('api') });
    const auth = new RedisStore({ sendCommand, prefix: rateLimitStorePrefix('auth') });
    expect(api.prefixKey('203.0.113.10')).toBe('rl:api:203.0.113.10');
    expect(auth.prefixKey('203.0.113.10')).toBe('rl:auth:203.0.113.10');
    expect(api.prefixKey('203.0.113.10')).not.toBe(auth.prefixKey('203.0.113.10'));
  });
});

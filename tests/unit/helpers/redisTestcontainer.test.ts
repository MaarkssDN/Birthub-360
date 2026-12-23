import { describe, expect, it } from 'vitest';
import {
  REDIS_PORT,
  REDIS_TESTCONTAINER_IMAGE,
  startRedisTestcontainer,
} from '../../helpers/redisTestcontainer.js';

describe('Agente 02 (Bento) - Testcontainers Redis Harness', () => {
  it('exporta configuração canônica do container Redis 7 Alpine e factory assíncrona', () => {
    expect(REDIS_TESTCONTAINER_IMAGE).toBe('valkey/valkey:8.1.13-alpine@sha256:bed06242130285d540e3ab29a3a4128b72a05aeef0753d89320d5c1bd9a3998f');
    expect(REDIS_PORT).toBe(6379);
    expect(typeof startRedisTestcontainer).toBe('function');
  });
});

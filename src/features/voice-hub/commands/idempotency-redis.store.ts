/**
 * Store Redis de idempotência de comandos de voz (resultado concluído).
 * Squad 60 — Tito. Retry que cai em outra instância devolve o resultado já
 * concluído sem reexecutar. Claim com token de posse renovável: execução
 * mais longa que o TTL renova o claim sem perdê-lo para retry concorrente,
 * e renovação/liberação só valem para o dono (Lua compare-and-act) —
 * claim expirado e readquirido por outra instância nunca é tocado pelo
 * dono anterior. Garantia transacional definitiva segue residual
 * (unique (organizationId, commandId) no banco).
 */
import { randomUUID } from 'node:crypto';
import { cacheConnection } from '../../../lib/queue/redis.js';
import type { VoiceIdempotencyStore } from './voice-command-router.js';

const PREFIX = 'voice-idempotency:';

const RENEW_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('pexpire', KEYS[1], ARGV[2])
else
  return 0
end`;

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end`;

interface RedisLike {
  set(key: string, value: string, mode: 'PX', ttlMs: number, nx?: 'NX'): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

export function createRedisVoiceIdempotencyStore(
  redis: RedisLike = cacheConnection as unknown as RedisLike,
): VoiceIdempotencyStore {
  return {
    async get(key) {
      const raw = await redis.get(PREFIX + key);
      return raw ? JSON.parse(raw) : undefined;
    },
    async set(key, entry, ttlMs) {
      await redis.set(PREFIX + key, JSON.stringify(entry), 'PX', ttlMs);
    },
    async claim(key, ttlMs) {
      const token = randomUUID();
      const res = await redis.set(`${PREFIX}claim:${key}`, token, 'PX', ttlMs, 'NX');
      return res === 'OK' ? token : false;
    },
    async renew(key, token, ttlMs) {
      const res = await redis.eval(RENEW_SCRIPT, 1, `${PREFIX}claim:${key}`, token, ttlMs);
      return res === 1;
    },
    async release(key, token) {
      if (!token) return;
      await redis.eval(RELEASE_SCRIPT, 1, `${PREFIX}claim:${key}`, token);
    },
    async delete(key) {
      await redis.del(PREFIX + key);
    },
  };
}

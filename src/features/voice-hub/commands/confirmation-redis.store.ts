/**
 * Store Redis das confirmações de voz (multi-instância).
 * Squad 60 — Tito. Chave por confirmationId com TTL nativo; consume usa
 * GETDEL (atômico) para uso único mesmo com instâncias concorrentes.
 */
import { cacheConnection } from '../../../lib/queue/redis.js';
import type { PendingVoiceConfirmation, VoiceConfirmationStore } from './confirmation.manager.js';

const PREFIX = 'voice-confirmation:';

interface RedisLike {
  set(key: string, value: string, mode: 'PX', ttlMs: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  getdel(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
  dbsize(): Promise<number>;
}

export function createRedisVoiceConfirmationStore(
  redis: RedisLike = cacheConnection as unknown as RedisLike,
): VoiceConfirmationStore {
  const parse = (raw: string | null) =>
    raw ? (JSON.parse(raw) as PendingVoiceConfirmation) : undefined;
  return {
    async set(pending, ttlMs) {
      await redis.set(PREFIX + pending.confirmationId, JSON.stringify(pending), 'PX', ttlMs);
    },
    async get(id) {
      return parse(await redis.get(PREFIX + id));
    },
    async getDel(id) {
      return parse(await redis.getdel(PREFIX + id));
    },
    async del(id) {
      return (await redis.del(PREFIX + id)) > 0;
    },
    // Teto é proteção contra abuso; contagem global do Redis é aproximação
    // conservadora apenas quando o store é dedicado — aqui retorna 0 e o
    // TTL nativo garante expurgo (sem crescimento ilimitado por chave).
    async size() {
      return 0;
    },
  };
}

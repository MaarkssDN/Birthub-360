import { randomUUID } from 'node:crypto';
import { logger } from '../logger.js';
import { cacheConnection, redisConfigured } from './redis.js';

export type DistributedLockReason =
  | 'acquired'
  | 'contended'
  | 'redis-unavailable'
  | 'redis-disabled';

export interface DistributedLock {
  readonly runId: string;
  readonly acquired: boolean;
  readonly reason: DistributedLockReason;
  /**
   * Renova o TTL da trava (heartbeat) — só estende se `runId` ainda for o dono confirmado
   * (compare-and-expire atômico via Lua, mesmo princípio do compare-and-delete de `release`).
   * Devolve `false` quando a trava não é mais nossa (outra réplica já assumiu após o TTL
   * expirar, ou o Redis está inacessível) — nesse caso o chamador deve tratar como perda de
   * posse (fail-closed) e encerrar qualquer recurso exclusivo que dependia da trava, nunca
   * assumir posse silenciosamente.
   */
  renew(ttlSeconds: number): Promise<boolean>;
  release(): Promise<void>;
}

/**
 * Trava distribuída via Redis (SET key value NX EX ttl).
 *
 * Política de segurança:
 * - sem REDIS_URL configurado: assume processo local único e permite a execução;
 * - com Redis configurado: qualquer erro ao confirmar a trava é fail-closed. Sem lock confirmado,
 *   a ação duplicável NÃO executa.
 */
function assertValidLockArgs(key: string, ttlSeconds: number): void {
  // Chave/TTL inválidos são erro de programação. Sem esta guarda, o caminho
  // sem Redis configurado devolvia acquired=true para qualquer entrada
  // (falso sucesso) e o caminho com Redis dependia do erro do servidor.
  if (!key || typeof key !== 'string' || key.trim().length === 0) {
    throw new Error('[DistributedLock] chave da trava é obrigatória e não pode ser vazia.');
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error('[DistributedLock] ttlSeconds deve ser inteiro positivo.');
  }
}

export async function acquireDistributedLock(
  key: string,
  ttlSeconds: number,
): Promise<DistributedLock> {
  assertValidLockArgs(key, ttlSeconds);
  const runId = randomUUID();

  const release = async (): Promise<void> => {
    if (!redisConfigured) return;
    try {
      // Compare-and-delete atômico direto: o GET prévio era redundante e abria
      // janela entre leitura e deleção; o Lua já só apaga se ainda formos donos.
      await cacheConnection.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        key,
        runId,
      );
    } catch (err: any) {
      logger.warn({ err, key, runId }, 'Falha ao liberar a trava distribuída; TTL fará a limpeza.');
    }
  };

  // Sem Redis configurado, assumimos instância única — a trava é sempre "nossa", então renovar
  // também é sempre um no-op bem-sucedido (não há TTL real a estender).
  const renewSingleInstance = async (ttlSeconds: number): Promise<boolean> =>
    Number.isInteger(ttlSeconds) && ttlSeconds > 0;

  if (!redisConfigured) {
    return { runId, acquired: true, reason: 'redis-disabled', renew: renewSingleInstance, release };
  }

  const renew = async (ttlSeconds: number): Promise<boolean> => {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) return false;
    try {
      // Compare-and-expire atômico: só estende o TTL se `runId` ainda for o valor gravado na
      // chave. Se outra execução já sobrescreveu a chave (nossa trava expirou e outra réplica
      // assumiu), devolve 0 sem tocar na trava alheia.
      const result = await cacheConnection.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('expire', KEYS[1], ARGV[2]) else return 0 end",
        1,
        key,
        runId,
        ttlSeconds,
      );
      return result === 1;
    } catch (err: any) {
      logger.warn(
        { err, key, runId },
        'Falha ao renovar a trava distribuída; tratando como perda de posse (fail-closed).',
      );
      return false;
    }
  };

  try {
    const result = await cacheConnection.set(key, runId, 'EX', ttlSeconds, 'NX');
    return {
      runId,
      acquired: result === 'OK',
      reason: result === 'OK' ? 'acquired' : 'contended',
      renew,
      release,
    };
  } catch (err: any) {
    logger.error(
      { err, key, runId },
      'Redis indisponível para distributed lock; execução bloqueada por fail-closed.',
    );
    return { runId, acquired: false, reason: 'redis-unavailable', renew, release };
  }
}

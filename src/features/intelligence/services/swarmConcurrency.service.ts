import { randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../../lib/queue/redis.js';

/**
 * Gate de concorrência e idempotência para missões do enxame (`/api/agent/swarm/*`).
 * Lote 2 Clara 71 (Pina 23 + Remo 17): slot distribuído em Redis/Valkey,
 * substituindo o Map do processo — multi-réplica passa a respeitar teto por
 * org e o 409 de duplicidade, e restart/kill -9 libera o slot pelo TTL.
 *
 * - Chave do slot: `swarm:slot:{orgId}:{sessionId}` SET NX + TTL
 *   (`SWARM_MISSION_SLOT_TTL_MS`, default 10 min), valor = token do dono;
 *   release só apaga com token igual (nunca libera slot alheio).
 * - Ativos por org: ZSET `swarm:active:{orgId}` (membro sessionId, score =
 *   expiração epoch ms); fila FIFO: ZSET `swarm:waiting:{orgId}` (score =
 *   entrada epoch ms). Aquisição/promoção são scripts Lua atômicos que
 *   primeiro expurgam ativos expirados.
 * - Teto `SWARM_MAX_CONCURRENT_MISSIONS` (default 4, clamp 1–8); fila com
 *   timeout `SWARM_MISSION_QUEUE_TIMEOUT_MS` (default 60s) → 'timeout' (429).
 * - Idempotência: mesmo `sessionId` ativo ou aguardando na mesma org →
 *   'duplicate' (409). Orgs distintas nunca colidem (chaves por org).
 * - Fail-closed (desenho Clara, decisão Astra/007): sem Redis configurado ou
 *   com erro de Redis, retorna 'unavailable' (503 honesto na rota) — NUNCA
 *   volta ao Map silenciosamente fingindo garantia distribuída.
 */

export type AcquireResult = 'acquired' | 'queued' | 'duplicate' | 'timeout' | 'unavailable';

const DEFAULT_MAX = 4;
const MAX_LIMIT = 8;
const DEFAULT_QUEUE_TIMEOUT_MS = 60_000;
const DEFAULT_SLOT_TTL_MS = 10 * 60_000;
const PROMOTE_POLL_MS = 200;

function maxConcurrent(): number {
  const raw = Number(process.env.SWARM_MAX_CONCURRENT_MISSIONS ?? DEFAULT_MAX);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_MAX;
  return Math.min(Math.floor(raw), MAX_LIMIT);
}

function queueTimeoutMs(): number {
  const raw = Number(process.env.SWARM_MISSION_QUEUE_TIMEOUT_MS ?? DEFAULT_QUEUE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_QUEUE_TIMEOUT_MS;
}

function slotTtlMs(): number {
  const raw = Number(process.env.SWARM_MISSION_SLOT_TTL_MS ?? DEFAULT_SLOT_TTL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SLOT_TTL_MS;
}

export type TryAcquireOutcome =
  | { kind: 'acquired' }
  | { kind: 'duplicate' }
  | { kind: 'waiting'; position: number };

export interface SwarmSlotStore {
  tryAcquire(
    organizationId: string,
    sessionId: string,
    token: string,
    max: number,
    ttlMs: number,
    nowMs: number,
    queueTimeoutMs: number,
  ): Promise<TryAcquireOutcome>;
  /** Promove se for o primeiro da fila e houver capacidade. */
  tryPromote(
    organizationId: string,
    sessionId: string,
    token: string,
    max: number,
    ttlMs: number,
    nowMs: number,
    queueTimeoutMs: number,
  ): Promise<boolean>;
  release(organizationId: string, sessionId: string, token: string): Promise<void>;
  /** Heartbeat: renova TTL do slot ativo; false = slot perdido (expirou/foi tomado). */
  renew(
    organizationId: string,
    sessionId: string,
    token: string,
    ttlMs: number,
    nowMs: number,
  ): Promise<boolean>;
  cancelWait(organizationId: string, sessionId: string, token: string): Promise<void>;
  counts(organizationId: string, nowMs: number, queueTimeoutMs: number): Promise<{ active: number; waiting: number }>;
}

const slotKey = (org: string, session: string) => `swarm:slot:{${org}}:${session}`;
const activeKey = (org: string) => `swarm:active:{${org}}`;
const waitingKey = (org: string) => `swarm:waiting:{${org}}`;
const waitingMetaKey = (org: string) => `swarm:waiting-meta:{${org}}`;

// Fila FIFO exata (R2): lista Redis preserva ordem de chegada mesmo no mesmo
// milissegundo (zset por score empatava e ordenava lexicográfico). O hash
// waiting-meta guarda "desdeMs:vistoMs:token" por sessionId: poda de waiter morto
// pela cabeça e cancelamento só pelo dono do token (R3).
const PRUNE_WAITING_LUA = `
local function pruneWaiting(nowMs, queueTimeoutMs)
  while true do
    local head = redis.call('LINDEX', KEYS[3], 0)
    if not head then break end
    local meta = redis.call('HGET', KEYS[4], head)
    if not meta then
      redis.call('LPOP', KEYS[3])
    else
      local sinceMs, seenMs = string.match(meta, '^(%d+):(%d+):')
      -- Waiter vivo renova vistoMs a cada polling (tryPromote); morto para de
      -- renovar e e podado em ~queueTimeout/6, sem segurar a cabeca 60s.
      local staleMs = math.min(queueTimeoutMs, math.max(2000, math.floor(queueTimeoutMs / 6)))
      if tonumber(sinceMs) <= nowMs - queueTimeoutMs or tonumber(seenMs) <= nowMs - staleMs then
        redis.call('LPOP', KEYS[3])
        redis.call('HDEL', KEYS[4], head)
      else
        break
      end
    end
  end
end
`;

// KEYS: slot, active, waiting, waiting-meta. ARGV: sessionId, token, max, ttlMs, nowMs, queueTimeoutMs.
// Retorna 'acquired' | 'duplicate' | posição na fila (número >= 1).
const TRY_ACQUIRE_LUA = PRUNE_WAITING_LUA + `
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[5])
pruneWaiting(tonumber(ARGV[5]), tonumber(ARGV[6]))
if redis.call('ZSCORE', KEYS[2], ARGV[1]) or redis.call('HEXISTS', KEYS[4], ARGV[1]) == 1 then
  return 'duplicate'
end
-- Anti-fura-fila (convergência 17 Remo): capacidade livre com fila esperando
-- pertence à cabeça da fila; recém-chegado enfileira atrás, nunca passa.
if redis.call('ZCARD', KEYS[2]) < tonumber(ARGV[3]) and redis.call('LLEN', KEYS[3]) == 0 then
  if redis.call('SET', KEYS[1], ARGV[2], 'NX', 'PX', ARGV[4]) then
    redis.call('ZADD', KEYS[2], tonumber(ARGV[5]) + tonumber(ARGV[4]), ARGV[1])
    return 'acquired'
  end
  return 'duplicate'
end
redis.call('HSET', KEYS[4], ARGV[1], ARGV[5] .. ':' .. ARGV[5] .. ':' .. ARGV[2])
return redis.call('RPUSH', KEYS[3], ARGV[1])
`;

// KEYS: slot, active, waiting, waiting-meta. ARGV: sessionId, token, max, ttlMs, nowMs, queueTimeoutMs.
// Retorna 1 se promoveu, 0 se continua aguardando.
const TRY_PROMOTE_LUA = PRUNE_WAITING_LUA + `
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[5])
pruneWaiting(tonumber(ARGV[5]), tonumber(ARGV[6]))
local ownMeta = redis.call('HGET', KEYS[4], ARGV[1])
if ownMeta and string.match(ownMeta, '^%d+:%d+:(.+)$') == ARGV[2] then
  local sinceMs = string.match(ownMeta, '^(%d+):')
  redis.call('HSET', KEYS[4], ARGV[1], sinceMs .. ':' .. ARGV[5] .. ':' .. ARGV[2])
end
if redis.call('LINDEX', KEYS[3], 0) ~= ARGV[1] then return 0 end
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[3]) then return 0 end
if not redis.call('SET', KEYS[1], ARGV[2], 'NX', 'PX', ARGV[4]) then return 0 end
redis.call('LPOP', KEYS[3])
redis.call('HDEL', KEYS[4], ARGV[1])
redis.call('ZADD', KEYS[2], tonumber(ARGV[5]) + tonumber(ARGV[4]), ARGV[1])
return 1
`;

// KEYS: slot, active. ARGV: sessionId, token. Só o dono libera.
const RELEASE_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[2] then
  redis.call('DEL', KEYS[1])
  redis.call('ZREM', KEYS[2], ARGV[1])
  return 1
end
return 0
`;

// KEYS: slot, active. ARGV: sessionId, token, ttlMs, nowMs. Heartbeat do dono:
// missão longa não perde o slot por TTL; processo morto para de renovar e o
// slot expira como antes. Retorna 0 se o slot já não é do token.
const RENEW_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[2] then
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
  redis.call('ZADD', KEYS[2], tonumber(ARGV[4]) + tonumber(ARGV[3]), ARGV[1])
  return 1
end
return 0
`;

// KEYS: waiting, waiting-meta. ARGV: sessionId, token. Só o dono cancela (R3).
const CANCEL_WAIT_LUA = `
local meta = redis.call('HGET', KEYS[2], ARGV[1])
if meta and string.match(meta, '^%d+:%d+:(.+)$') == ARGV[2] then
  redis.call('LREM', KEYS[1], 0, ARGV[1])
  redis.call('HDEL', KEYS[2], ARGV[1])
  return 1
end
return 0
`;

// KEYS: active, waiting, waiting-meta. ARGV: nowMs, queueTimeoutMs.
// Poda ativos vencidos e cabeça da fila morta antes de contar (R4).
const COUNTS_LUA = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
while true do
  local head = redis.call('LINDEX', KEYS[2], 0)
  if not head then break end
  local meta = redis.call('HGET', KEYS[3], head)
  if not meta then redis.call('LPOP', KEYS[2])
  else
    local sinceMs, seenMs = string.match(meta, '^(%d+):(%d+):')
    local staleMs = math.min(tonumber(ARGV[2]), math.max(2000, math.floor(tonumber(ARGV[2]) / 6)))
    if tonumber(sinceMs) <= tonumber(ARGV[1]) - tonumber(ARGV[2]) or tonumber(seenMs) <= tonumber(ARGV[1]) - staleMs then
      redis.call('LPOP', KEYS[2]); redis.call('HDEL', KEYS[3], head)
    else break end
  end
end
return {redis.call('ZCARD', KEYS[1]), redis.call('LLEN', KEYS[2])}
`;

export function createRedisSwarmSlotStore(
  client: Pick<typeof cacheConnection, 'eval'>,
): SwarmSlotStore {
  return {
    async tryAcquire(organizationId, sessionId, token, max, ttlMs, nowMs, queueTimeoutMs) {
      const result = await client.eval(
        TRY_ACQUIRE_LUA,
        4,
        slotKey(organizationId, sessionId),
        activeKey(organizationId),
        waitingKey(organizationId),
        waitingMetaKey(organizationId),
        sessionId,
        token,
        String(max),
        String(ttlMs),
        String(nowMs),
        String(queueTimeoutMs),
      );
      if (result === 'acquired') return { kind: 'acquired' };
      if (result === 'duplicate') return { kind: 'duplicate' };
      return { kind: 'waiting', position: Number(result) };
    },
    async tryPromote(organizationId, sessionId, token, max, ttlMs, nowMs, queueTimeoutMs) {
      const result = await client.eval(
        TRY_PROMOTE_LUA,
        4,
        slotKey(organizationId, sessionId),
        activeKey(organizationId),
        waitingKey(organizationId),
        waitingMetaKey(organizationId),
        sessionId,
        token,
        String(max),
        String(ttlMs),
        String(nowMs),
        String(queueTimeoutMs),
      );
      return Number(result) === 1;
    },
    async release(organizationId, sessionId, token) {
      await client.eval(
        RELEASE_LUA,
        2,
        slotKey(organizationId, sessionId),
        activeKey(organizationId),
        sessionId,
        token,
      );
    },
    async renew(organizationId, sessionId, token, ttlMs, nowMs) {
      const result = await client.eval(
        RENEW_LUA,
        2,
        slotKey(organizationId, sessionId),
        activeKey(organizationId),
        sessionId,
        token,
        String(ttlMs),
        String(nowMs),
      );
      return Number(result) === 1;
    },
    async cancelWait(organizationId, sessionId, token) {
      await client.eval(
        CANCEL_WAIT_LUA,
        2,
        waitingKey(organizationId),
        waitingMetaKey(organizationId),
        sessionId,
        token,
      );
    },
    async counts(organizationId, nowMs, queueTimeoutMs) {
      const [active, waiting] = (await client.eval(
        COUNTS_LUA,
        3,
        activeKey(organizationId),
        waitingKey(organizationId),
        waitingMetaKey(organizationId),
        String(nowMs),
        String(queueTimeoutMs),
      )) as [number, number];
      return { active, waiting };
    },
  };
}

let storeOverride: SwarmSlotStore | null | undefined;

/** Injeção para testes; `null` força fail-closed. */
export function setSwarmSlotStoreForTests(store: SwarmSlotStore | null | undefined): void {
  storeOverride = store;
}

function slotStore(): SwarmSlotStore | null {
  if (storeOverride !== undefined) return storeOverride;
  if (!redisConfigured) return null;
  return createRedisSwarmSlotStore(cacheConnection);
}

/** Tokens dos slots detidos por ESTE processo (release exige o token). */
const ownedTokens = new Map<string, string>();
const ownedKey = (org: string, session: string) => `${org}\u0000${session}`;
/** Esperas locais canceláveis (cliente desconectou antes do slot). */
const localWaiters = new Map<string, () => void>();
/** Heartbeats de renovação do TTL por slot detido neste processo. */
const heartbeats = new Map<string, NodeJS.Timeout>();

function startHeartbeat(store: SwarmSlotStore, organizationId: string, sessionId: string, token: string): void {
  stopHeartbeat(organizationId, sessionId);
  const ttl = slotTtlMs();
  const intervalMs = Math.max(10, Math.floor(ttl / 3));
  const timer = setInterval(() => {
    void store
      .renew(organizationId, sessionId, token, ttl, Date.now())
      .then((alive) => {
        if (!alive) {
          logger.error(
            { organizationId, sessionId },
            'Slot do enxame perdido durante a missão (TTL expirou ou foi tomado); heartbeat encerrado',
          );
          stopHeartbeat(organizationId, sessionId);
        }
      })
      .catch((err) =>
        logger.error({ err, organizationId, sessionId }, 'Heartbeat do slot do enxame falhou'),
      );
  }, intervalMs);
  timer.unref?.();
  heartbeats.set(ownedKey(organizationId, sessionId), timer);
}

function stopHeartbeat(organizationId: string, sessionId: string): void {
  const timer = heartbeats.get(ownedKey(organizationId, sessionId));
  if (timer) clearInterval(timer);
  heartbeats.delete(ownedKey(organizationId, sessionId));
}

/**
 * Tenta reservar um slot de execução para a missão.
 * 'acquired' imediato ou após fila FIFO; 'duplicate' = mesmo sessionId já
 * em voo na org; 'timeout' = fila esgotada (429); 'unavailable' = Redis
 * indisponível/não configurado (503, fail-closed).
 */
export async function acquireMissionSlot(
  organizationId: string,
  sessionId: string,
  onQueued?: (position: number) => void,
): Promise<AcquireResult> {
  const store = slotStore();
  if (!store) {
    logger.error(
      { organizationId },
      'Slot do enxame recusado: Redis não configurado (fail-closed, sem fallback em memória)',
    );
    return 'unavailable';
  }
  const token = randomUUID();
  let outcome: TryAcquireOutcome;
  try {
    outcome = await store.tryAcquire(
      organizationId,
      sessionId,
      token,
      maxConcurrent(),
      slotTtlMs(),
      Date.now(),
      queueTimeoutMs(),
    );
  } catch (err) {
    logger.error({ err, organizationId }, 'Slot do enxame recusado: erro de Redis (fail-closed)');
    return 'unavailable';
  }
  if (outcome.kind === 'duplicate') return 'duplicate';
  if (outcome.kind === 'acquired') {
    ownedTokens.set(ownedKey(organizationId, sessionId), token);
    startHeartbeat(store, organizationId, sessionId, token);
    return 'acquired';
  }

  onQueued?.(outcome.position);
  const deadline = Date.now() + queueTimeoutMs();
  // Polling nunca maior que o timeout da fila (senão o deadline vence antes
  // da primeira tentativa de promoção).
  const pollMs = Math.max(10, Math.min(PROMOTE_POLL_MS, Math.floor(queueTimeoutMs() / 4)));
  return new Promise<AcquireResult>((resolve) => {
    let settled = false;
    const settle = (result: AcquireResult) => {
      if (settled) return;
      settled = true;
      localWaiters.delete(ownedKey(organizationId, sessionId));
      resolve(result);
    };
    localWaiters.set(ownedKey(organizationId, sessionId), () => {
      void store.cancelWait(organizationId, sessionId, token).catch(() => undefined);
      settle('timeout');
    });
    const poll = async () => {
      if (settled) return;
      if (Date.now() >= deadline) {
        await store.cancelWait(organizationId, sessionId, token).catch(() => undefined);
        settle('timeout');
        return;
      }
      try {
        const promoted = await store.tryPromote(
          organizationId,
          sessionId,
          token,
          maxConcurrent(),
          slotTtlMs(),
          Date.now(),
          queueTimeoutMs(),
        );
        if (promoted) {
          ownedTokens.set(ownedKey(organizationId, sessionId), token);
          startHeartbeat(store, organizationId, sessionId, token);
          settle('acquired');
          return;
        }
      } catch (err) {
        logger.error(
          { err, organizationId },
          'Espera de slot do enxame abortada: erro de Redis (fail-closed)',
        );
        await store.cancelWait(organizationId, sessionId, token).catch(() => undefined);
        settle('unavailable');
        return;
      }
      setTimeout(() => void poll(), pollMs);
    };
    setTimeout(() => void poll(), pollMs);
  });
}

/** Libera o slot (só o dono, via token). Fire-and-forget com log: TTL é a rede de segurança. */
export function releaseMissionSlot(organizationId: string, sessionId: string): void {
  stopHeartbeat(organizationId, sessionId);
  const token = ownedTokens.get(ownedKey(organizationId, sessionId));
  ownedTokens.delete(ownedKey(organizationId, sessionId));
  const store = slotStore();
  if (!store || !token) return;
  void store.release(organizationId, sessionId, token).catch((err) => {
    logger.error(
      { err, organizationId },
      'Falha ao liberar slot do enxame; expiração por TTL libera',
    );
  });
}

/** Cancela uma espera na fila (ex.: cliente desconectou antes do slot). */
export function cancelMissionWait(organizationId: string, sessionId: string): void {
  const cancel = localWaiters.get(ownedKey(organizationId, sessionId));
  if (cancel) {
    cancel();
    return;
  }
  // Sem waiter local não há token: nunca cancelar espera de outro processo (R3).
}

/**
 * Estado distribuído real (Redis). Sem Redis, contagens `null` honestas —
 * nunca número local disfarçado de global.
 */
export async function getSwarmConcurrencyStateDistributed(organizationId: string) {
  const store = slotStore();
  if (!store) return { maxConcurrent: maxConcurrent(), active: null, waiting: null };
  try {
    const { active, waiting } = await store.counts(organizationId, Date.now(), queueTimeoutMs());
    return { maxConcurrent: maxConcurrent(), active, waiting };
  } catch (err) {
    logger.error({ err, organizationId }, 'Estado de concorrência do enxame indisponível');
    return { maxConcurrent: maxConcurrent(), active: null, waiting: null };
  }
}

/**
 * Compatibilidade síncrona (rotas de observabilidade): contagens DESTE
 * processo (slots detidos + esperas locais), não o total distribuído.
 * Fonte global é `getSwarmConcurrencyStateDistributed` (Lote 5 Clara).
 */
export function getSwarmConcurrencyState(organizationId?: string) {
  let active = 0;
  let waiting = 0;
  const orgs = new Set<string>();
  for (const key of ownedTokens.keys()) {
    const org = key.split('\u0000')[0];
    orgs.add(org);
    if (!organizationId || org === organizationId) active++;
  }
  for (const key of localWaiters.keys()) {
    const org = key.split('\u0000')[0];
    orgs.add(org);
    if (!organizationId || org === organizationId) waiting++;
  }
  return organizationId
    ? { maxConcurrent: maxConcurrent(), active, waiting }
    : { maxConcurrent: maxConcurrent(), active, waiting, organizations: orgs.size };
}

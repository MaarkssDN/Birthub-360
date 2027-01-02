import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireMissionSlot,
  cancelMissionWait,
  getSwarmConcurrencyState,
  getSwarmConcurrencyStateDistributed,
  releaseMissionSlot,
  setSwarmSlotStoreForTests,
  type SwarmSlotStore,
} from '../../../../../src/features/intelligence/services/swarmConcurrency.service.js';

// Lote 2 Clara 71 (Pina 23): slot distribuído. O store falso abaixo emula a
// semântica dos scripts Lua (ativo com expiração, fila FIFO, token do dono);
// a prova dos scripts contra Redis/Valkey real é do CI/container — aqui
// provamos o comportamento do serviço sobre um store compartilhado, que é o
// que dois processos enxergariam.

function createFakeStore(): SwarmSlotStore {
  const active = new Map<string, Map<string, { token: string; expiresAt: number }>>();
  const waiting = new Map<string, Array<{ session: string; since: number; seen: number; token: string }>>();
  const orgActive = (org: string) => {
    let m = active.get(org);
    if (!m) {
      m = new Map();
      active.set(org, m);
    }
    return m;
  };
  const orgWaiting = (org: string) => {
    let q = waiting.get(org);
    if (!q) {
      q = [];
      waiting.set(org, q);
    }
    return q;
  };
  const purge = (org: string, nowMs: number, queueTimeoutMs = Number.POSITIVE_INFINITY) => {
    for (const [session, slot] of orgActive(org)) {
      if (slot.expiresAt <= nowMs) orgActive(org).delete(session);
    }
    const q = orgWaiting(org);
    const staleMs = Math.min(queueTimeoutMs, Math.max(2000, Math.floor(queueTimeoutMs / 6)));
    while (
      q.length > 0 &&
      (q[0].since <= nowMs - queueTimeoutMs || q[0].seen <= nowMs - staleMs)
    ) {
      q.shift();
    }
  };
  return {
    async tryAcquire(org, session, token, max, ttlMs, nowMs, queueTimeoutMs) {
      purge(org, nowMs, queueTimeoutMs);
      if (orgActive(org).has(session) || orgWaiting(org).some((w) => w.session === session)) {
        return { kind: 'duplicate' };
      }
      // Anti-fura-fila: capacidade livre com fila esperando é da cabeça da fila.
      if (orgActive(org).size < max && orgWaiting(org).length === 0) {
        orgActive(org).set(session, { token, expiresAt: nowMs + ttlMs });
        return { kind: 'acquired' };
      }
      orgWaiting(org).push({ session, since: nowMs, seen: nowMs, token });
      return { kind: 'waiting', position: orgWaiting(org).length };
    },
    async tryPromote(org, session, token, max, ttlMs, nowMs, queueTimeoutMs) {
      purge(org, nowMs, queueTimeoutMs);
      const own = orgWaiting(org).find((w) => w.session === session && w.token === token);
      if (own) own.seen = nowMs;
      if (orgWaiting(org)[0]?.session !== session || orgActive(org).size >= max) return false;
      orgWaiting(org).shift();
      orgActive(org).set(session, { token, expiresAt: nowMs + ttlMs });
      return true;
    },
    async release(org, session, token) {
      if (orgActive(org).get(session)?.token === token) orgActive(org).delete(session);
    },
    async renew(org, session, token, ttlMs, nowMs) {
      const slot = orgActive(org).get(session);
      if (!slot || slot.token !== token || slot.expiresAt <= nowMs) return false;
      slot.expiresAt = nowMs + ttlMs;
      return true;
    },
    async cancelWait(org, session, token) {
      const q = orgWaiting(org);
      const idx = q.findIndex((w) => w.session === session && w.token === token);
      if (idx !== -1) q.splice(idx, 1);
    },
    async counts(org, nowMs, queueTimeoutMs) {
      purge(org, nowMs, queueTimeoutMs);
      return { active: orgActive(org).size, waiting: orgWaiting(org).length };
    },
  };
}

const ENV_KEYS = [
  'SWARM_MAX_CONCURRENT_MISSIONS',
  'SWARM_MISSION_QUEUE_TIMEOUT_MS',
  'SWARM_MISSION_SLOT_TTL_MS',
] as const;
const savedEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

function setMax(n: number) {
  process.env.SWARM_MAX_CONCURRENT_MISSIONS = String(n);
}

beforeEach(() => {
  setSwarmSlotStoreForTests(createFakeStore());
});

afterEach(() => {
  setSwarmSlotStoreForTests(undefined);
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  vi.useRealTimers();
});

describe('swarmConcurrency.service (slot distribuído)', () => {
  it('concede slot imediato abaixo do limite e libera depois', async () => {
    setMax(2);
    const org = 'org-a1';
    await expect(acquireMissionSlot(org, 's1')).resolves.toBe('acquired');
    expect(getSwarmConcurrencyState(org).active).toBe(1);
    await expect(getSwarmConcurrencyStateDistributed(org)).resolves.toMatchObject({ active: 1 });
    releaseMissionSlot(org, 's1');
    expect(getSwarmConcurrencyState(org).active).toBe(0);
  });

  it('rejeita sessionId duplicado na mesma org (idempotência)', async () => {
    setMax(4);
    const org = 'org-a2';
    await acquireMissionSlot(org, 'dup-1');
    await expect(acquireMissionSlot(org, 'dup-1')).resolves.toBe('duplicate');
    releaseMissionSlot(org, 'dup-1');
    await vi.waitFor(async () => {
      await expect(acquireMissionSlot(org, 'dup-1')).resolves.toBe('acquired');
    });
    releaseMissionSlot(org, 'dup-1');
  });

  it('mesmo sessionId em orgs diferentes NÃO colide (isolamento tenant)', async () => {
    setMax(1);
    await acquireMissionSlot('org-a3', 'shared-sid');
    await expect(acquireMissionSlot('org-b3', 'shared-sid')).resolves.toBe('acquired');
    releaseMissionSlot('org-a3', 'shared-sid');
    releaseMissionSlot('org-b3', 'shared-sid');
  });

  it('enfileira além do limite e promove na ordem FIFO ao liberar', async () => {
    setMax(1);
    const org = 'org-a4';
    await acquireMissionSlot(org, 'first');

    const order: string[] = [];
    const p2 = acquireMissionSlot(org, 'second').then((r) => {
      order.push(`second:${r}`);
      return r;
    });
    const p3 = acquireMissionSlot(org, 'third').then((r) => {
      order.push(`third:${r}`);
      return r;
    });

    await vi.waitFor(() => expect(getSwarmConcurrencyState(org).waiting).toBe(2));

    releaseMissionSlot(org, 'first');
    await expect(p2).resolves.toBe('acquired');
    expect(getSwarmConcurrencyState(org).active).toBe(1);

    releaseMissionSlot(org, 'second');
    await expect(p3).resolves.toBe('acquired');
    expect(order).toEqual(['second:acquired', 'third:acquired']);
    releaseMissionSlot(org, 'third');
  });

  it('notifica posição na fila via callback onQueued', async () => {
    setMax(1);
    const org = 'org-a5';
    await acquireMissionSlot(org, 'holder');
    const positions: number[] = [];
    const p = acquireMissionSlot(org, 'waiter', (pos) => positions.push(pos));
    await vi.waitFor(() => expect(positions).toEqual([1]));
    releaseMissionSlot(org, 'holder');
    await expect(p).resolves.toBe('acquired');
    releaseMissionSlot(org, 'waiter');
  });

  it('timeout na fila retorna timeout e libera a espera', async () => {
    process.env.SWARM_MISSION_QUEUE_TIMEOUT_MS = '50';
    setMax(1);
    const org = 'org-a6';
    await acquireMissionSlot(org, 'holder');
    const p = acquireMissionSlot(org, 'stuck');
    await expect(p).resolves.toBe('timeout');
    expect(getSwarmConcurrencyState(org).waiting).toBe(0);
    releaseMissionSlot(org, 'holder');
  });

  it('cancelMissionWait remove waiter sem afetar o ativo', async () => {
    setMax(1);
    const org = 'org-a7';
    await acquireMissionSlot(org, 'holder');
    const p = acquireMissionSlot(org, 'cancel-me');
    await vi.waitFor(() => expect(getSwarmConcurrencyState(org).waiting).toBe(1));
    cancelMissionWait(org, 'cancel-me');
    await expect(p).resolves.toBe('timeout');
    expect(getSwarmConcurrencyState(org).waiting).toBe(0);
    expect(getSwarmConcurrencyState(org).active).toBe(1);
    releaseMissionSlot(org, 'holder');
  });

  it('limite é configurável e clampeado em 8', async () => {
    process.env.SWARM_MAX_CONCURRENT_MISSIONS = '99';
    const org = 'org-a8';
    for (let i = 0; i < 8; i++) {
      await expect(acquireMissionSlot(org, `m${i}`)).resolves.toBe('acquired');
    }
    expect(getSwarmConcurrencyState(org).maxConcurrent).toBe(8);
    const ninth = acquireMissionSlot(org, 'm8');
    await vi.waitFor(() => expect(getSwarmConcurrencyState(org).waiting).toBe(1));
    for (let i = 0; i < 8; i++) releaseMissionSlot(org, `m${i}`);
    await expect(ninth).resolves.toBe('acquired');
    releaseMissionSlot(org, 'm8');
  });

  it('slot expira pelo TTL sem heartbeat/release (kill -9 do processo dono)', async () => {
    process.env.SWARM_MISSION_SLOT_TTL_MS = '30';
    setMax(1);
    const org = 'org-a9';
    // Processo morto = slot adquirido direto no store, sem heartbeat renovando.
    const deadStore = createFakeStore();
    setSwarmSlotStoreForTests(deadStore);
    await deadStore.tryAcquire(org, 'crashed', 'token-morto', 1, 30, Date.now(), 60_000);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await expect(acquireMissionSlot(org, 'crashed')).resolves.toBe('acquired');
    releaseMissionSlot(org, 'crashed');
  });

  it('waiter morto (sem polling) expira e não bloqueia a FIFO', async () => {
    process.env.SWARM_MISSION_QUEUE_TIMEOUT_MS = '300';
    setMax(1);
    const org = 'org-a12';
    await acquireMissionSlot(org, 'holder');
    // Waiter que nunca faz polling de novo: simula processo morto na fila
    // adquirindo direto no store compartilhado via segundo acquire cancelado
    // pelo timeout local; o próximo da fila deve ser promovido ao liberar.
    const dead = acquireMissionSlot(org, 'dead-waiter');
    await vi.waitFor(() => expect(getSwarmConcurrencyState(org).waiting).toBe(1));
    await expect(dead).resolves.toBe('timeout');
    const next = acquireMissionSlot(org, 'next');
    releaseMissionSlot(org, 'holder');
    await expect(next).resolves.toBe('acquired');
    releaseMissionSlot(org, 'next');
  });

  it('fail-closed sem store/Redis: unavailable, nunca fallback em memória', async () => {
    setSwarmSlotStoreForTests(null);
    await expect(acquireMissionSlot('org-a10', 's1')).resolves.toBe('unavailable');
    await expect(getSwarmConcurrencyStateDistributed('org-a10')).resolves.toMatchObject({
      active: null,
      waiting: null,
    });
  });

  it('fail-closed com erro de Redis no acquire: unavailable', async () => {
    const broken: SwarmSlotStore = {
      ...createFakeStore(),
      tryAcquire: async () => {
        throw new Error('redis down');
      },
    };
    setSwarmSlotStoreForTests(broken);
    await expect(acquireMissionSlot('org-a11', 's1')).resolves.toBe('unavailable');
  });

  it('anti-fura-fila: recém-chegado não passa na frente de quem espera (convergência 17)', async () => {
    setMax(1);
    const org = 'org-conv-1';
    await acquireMissionSlot(org, 'holder');
    const waiter = acquireMissionSlot(org, 'waiter');
    await new Promise((r) => setTimeout(r, 30));
    releaseMissionSlot(org, 'holder');
    // Capacidade livre, mas a cabeça da fila ainda não promoveu (polling):
    // o recém-chegado enfileira atrás, nunca adquire direto.
    const newcomer = acquireMissionSlot(org, 'newcomer');
    await expect(waiter).resolves.toBe('acquired');
    releaseMissionSlot(org, 'waiter');
    await expect(newcomer).resolves.toBe('acquired');
    releaseMissionSlot(org, 'newcomer');
  });

  it('heartbeat renova o TTL: missão longa não perde o slot nem admite duplicada', async () => {
    setMax(1);
    process.env.SWARM_MISSION_SLOT_TTL_MS = '300';
    const org = 'org-hb-1';
    await expect(acquireMissionSlot(org, 'longa')).resolves.toBe('acquired');
    // Sem heartbeat o slot expiraria em 300ms; espera 2,5x o TTL.
    await new Promise((r) => setTimeout(r, 750));
    await expect(acquireMissionSlot(org, 'longa')).resolves.toBe('duplicate');
    releaseMissionSlot(org, 'longa');
    await expect(acquireMissionSlot(org, 'longa')).resolves.toBe('acquired');
    releaseMissionSlot(org, 'longa');
  });
});

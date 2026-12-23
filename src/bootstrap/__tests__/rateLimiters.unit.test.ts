import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AUTH-27 (Nera 96, 18/12/2026) — fiação dos rate limiters de borda
 * (`src/bootstrap/rateLimiters.ts`), em especial o `authLimiter` de
 * `/api/auth` (camada 2 do mapa em `src/lib/auth/README.md`): janela, cota
 * vinda do ambiente, skip só de GET (get-session/callback OAuth não consomem
 * a cota de força bruta), ordem `authenticateToken` → limiter nas rotas
 * protegidas e escolha do store (Redis só em produção com filas; sem Redis,
 * memória do processo em vez de derrubar a rota).
 *
 * Limite declarado: `express-rate-limit`, Redis e ambiente são mockados —
 * isto fixa a CONFIGURAÇÃO montada, não o comportamento de contagem da lib
 * nem um Redis real. A contagem/janela em si é responsabilidade da lib.
 */

const state = vi.hoisted(() => ({
  env: {
    NODE_ENV: 'test',
    API_RATE_LIMIT_MAX: 600,
    AI_RATE_LIMIT_MAX: 15,
    AUTH_RATE_LIMIT_MAX: 7,
    BUG_REPORT_RATE_LIMIT_MAX: 10,
    PUBLIC_LEAD_RATE_LIMIT_MAX: 10,
    EXPORT_RATE_LIMIT_MAX: 10,
    PUBLIC_BOOKING_RATE_LIMIT_MAX: 10,
  } as Record<string, unknown>,
  queuesEnabled: false,
  configs: [] as Array<Record<string, unknown>>,
  redisStoreInstances: 0,
}));

vi.mock('../../config/env.js', () => ({ env: state.env }));

vi.mock('../../lib/queue/redis.js', () => ({
  get queuesEnabled() {
    return state.queuesEnabled;
 * Helper redisStoreOrMemory (DSP-H50-REDIS-EXEC-20261217): fallback memória fora de
 * produção/sem filas e prefixo por limiter em produção — sem prefixo, limiters com a
 * mesma chave (organizationId cru: ai/bug/WhatsApp) somariam no mesmo contador Redis.
 * Sem Redis real: RedisStore e conexão mockados.
const envMock = { NODE_ENV: 'test' };
vi.mock('../../config/env.js', () => ({ env: envMock }));
const redisMock = { queuesEnabled: false };
    return redisMock.queuesEnabled;
  },
  rateLimiterConnection: { call: vi.fn() },
}));

vi.mock('express-rate-limit', () => ({
  default: (config: Record<string, unknown>) => {
    state.configs.push(config);
    const middleware = (_req: unknown, _res: unknown, next: () => void) => next();
    (middleware as { __config?: unknown }).__config = config;
    return middleware;
  },
  ipKeyGenerator: (ip: string) => `ip:${ip}`,
}));

vi.mock('rate-limit-redis', () => ({
  RedisStore: class {
    constructor() {
      state.redisStoreInstances += 1;
    }
  },
}));

const authenticateTokenMock = vi.fn((_req: unknown, _res: unknown, next: () => void) => next());
vi.mock('../../shared/middlewares/authenticateToken.js', () => ({
  authenticateToken: authenticateTokenMock,
}));

type Mount = { path: string; handlers: unknown[] };

async function loadAndApply(): Promise<Mount[]> {
  vi.resetModules();
  state.configs = [];
  state.redisStoreInstances = 0;
  const { applyRateLimiters } = await import('../rateLimiters.js');
  const mounts: Mount[] = [];
  const app = {
    use: (path: string, ...handlers: unknown[]) => {
      mounts.push({ path, handlers });
    },
  };
  applyRateLimiters(app as never);
  return mounts;
}

function configOf(mounts: Mount[], path: string): Record<string, unknown> {
  const mount = mounts.find((m) => m.path === path);
  expect(mount, `mount ${path}`).toBeDefined();
  const limiter = mount?.handlers[mount.handlers.length - 1] as { __config?: unknown };
  return limiter.__config as Record<string, unknown>;
}

beforeEach(() => {
  state.env.NODE_ENV = 'test';
  state.env.AUTH_RATE_LIMIT_MAX = 7;
  state.queuesEnabled = false;
});

describe('applyRateLimiters — authLimiter (FIX-AUTH-27)', () => {
  it('monta /api/auth com janela de 15min e cota vinda do ambiente', async () => {
    const mounts = await loadAndApply();
    const config = configOf(mounts, '/api/auth');
    expect(config.windowMs).toBe(15 * 60 * 1000);
    expect(config.max).toBe(7);
    expect(config.standardHeaders).toBe(true);
    expect(config.legacyHeaders).toBe(false);
    expect(config.message).toEqual({
      success: false,
      message: 'Muitas tentativas de autenticação. Tente novamente em 15 minutos.',
    });
  });

  it('skip só de GET: get-session/callback não consomem, POST de login consome', async () => {
    const mounts = await loadAndApply();
    const skip = configOf(mounts, '/api/auth').skip as (req: { method: string }) => boolean;
    expect(skip({ method: 'GET' })).toBe(true);
    expect(skip({ method: 'POST' })).toBe(false);
    expect(skip({ method: 'PUT' })).toBe(false);
    expect(skip({ method: 'DELETE' })).toBe(false);
  });

  it('authenticateToken roda antes do limiter nas rotas protegidas, e não nas públicas', async () => {
    const mounts = await loadAndApply();
    for (const path of [
      '/api/intelligence',
      '/api/agent',
      '/api/prospecting/ocr',
      '/api/knowledge',
      '/api/bug-reports',
      '/api/analytics/export',
      '/api/leads/export',
    ]) {
      const mount = mounts.find((m) => m.path === path);
      expect(mount?.handlers[0], path).toBe(authenticateTokenMock);
      expect(mount?.handlers).toHaveLength(2);
    }
    for (const path of [
      '/api',
      '/api/auth',
      '/api/public/demo-leads',
      '/api/public/lead-capture',
      '/api/public/data-subject-requests',
      '/api/calendar/book',
    ]) {
      const mount = mounts.find((m) => m.path === path);
      expect(mount?.handlers, path).toHaveLength(1);
      expect(mount?.handlers[0]).not.toBe(authenticateTokenMock);
    }
  });

  it('limiter de IA chaveia por tenant e cai para IP normalizado sem identidade', async () => {
    const mounts = await loadAndApply();
    const keyGenerator = configOf(mounts, '/api/intelligence').keyGenerator as (
      req: unknown,
    ) => string;
    expect(keyGenerator({ user: { organizationId: 'org-1' }, ip: '1.2.3.4' })).toBe('org-1');
    expect(keyGenerator({ ip: '1.2.3.4' })).toBe('ip:1.2.3.4');
    expect(keyGenerator({})).toBe('ip:unknown');
  });

  it('fora de produção o store é memória do processo (undefined), mesmo com filas', async () => {
    state.queuesEnabled = true;
    const mounts = await loadAndApply();
    expect(configOf(mounts, '/api/auth').store).toBeUndefined();
    expect(state.redisStoreInstances).toBe(0);
  });

  it('em produção com filas usa RedisStore; sem filas cai para memória sem derrubar a rota', async () => {
    state.env.NODE_ENV = 'production';
    state.queuesEnabled = true;
    let mounts = await loadAndApply();
    expect(configOf(mounts, '/api/auth').store).toBeDefined();
    expect(state.redisStoreInstances).toBeGreaterThan(0);

    state.queuesEnabled = false;
    mounts = await loadAndApply();
    expect(configOf(mounts, '/api/auth').store).toBeUndefined();
    expect(state.redisStoreInstances).toBe(0);
  authenticateToken: vi.fn(),
const redisStoreCtor = vi.fn(function (this: { prefix?: string }, opts: { prefix?: string }) {
  this.prefix = opts.prefix;
vi.mock('rate-limit-redis', () => ({ RedisStore: redisStoreCtor }));
const { redisStoreOrMemory } = await import('../rateLimiters.js');
describe('redisStoreOrMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    envMock.NODE_ENV = 'test';
    redisMock.queuesEnabled = false;
  it('fora de produção devolve undefined (fallback MemoryStore)', () => {
    redisMock.queuesEnabled = true;
    expect(redisStoreOrMemory('rl:wa-send:')).toBeUndefined();
    expect(redisStoreCtor).not.toHaveBeenCalled();
  it('produção sem filas/Redis devolve undefined (fallback MemoryStore)', () => {
    envMock.NODE_ENV = 'production';
    expect(redisStoreOrMemory('rl:wa-send:')).toBeUndefined();
    expect(redisStoreCtor).not.toHaveBeenCalled();
  it('produção com Redis cria RedisStore com o prefixo do limiter', () => {
    envMock.NODE_ENV = 'production';
    redisMock.queuesEnabled = true;
    const store = redisStoreOrMemory('rl:wa-send:') as unknown as { prefix?: string };
    expect(store).toBeDefined();
    expect(store.prefix).toBe('rl:wa-send:');
    expect(redisStoreCtor).toHaveBeenCalledWith(expect.objectContaining({ prefix: 'rl:wa-send:' }));
  it('prefixos distintos isolam contadores da mesma org entre limiters', () => {
    envMock.NODE_ENV = 'production';
    redisMock.queuesEnabled = true;
    const wa = redisStoreOrMemory('rl:wa-send:') as unknown as { prefix?: string };
    const ai = redisStoreOrMemory('rl:ai:') as unknown as { prefix?: string };
    expect(`${wa.prefix}org-1`).not.toBe(`${ai.prefix}org-1`);
  });
});

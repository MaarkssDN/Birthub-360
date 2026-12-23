import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Rate-limit por tenant+regra (G4): janela DESLIZANTE distribuída no Redis (sorted-set de
// timestamps via Lua, só tentativas permitidas persistem) com fallback em memória por
// instância. O Redis falso implementa a semântica do script (poda fora da janela, conta,
// grava se houver vaga e devolve [permitido, contagem]) para exercitar a lógica real.

const mocks = vi.hoisted(() => ({
  redisConfigured: true,
  evalFails: false,
  counters: new Map<string, Array<{ ts: number; member: string }>>(),
  zremFails: false,
  zremFailuresRemaining: 0,
  zremCalls: 0,
}));

vi.mock('../../../lib/queue/redis.js', () => ({
  get redisConfigured() {
    return mocks.redisConfigured;
  },
  cacheConnection: {
    eval: vi.fn(
      async (
        _script: string,
        _numKeys: number,
        key: string,
        nowRaw: string,
        windowRaw: string,
        limitRaw: string,
        member: string,
      ) => {
        if (mocks.evalFails) throw new Error('ECONNREFUSED');
        const now = Number(nowRaw);
        const windowMs = Number(windowRaw);
        const limit = Number(limitRaw);
        const kept = (mocks.counters.get(key) ?? []).filter((slot) => slot.ts > now - windowMs);
        if (kept.length < limit) {
          kept.push({ ts: now, member });
          mocks.counters.set(key, kept);
          return [1, kept.length];
        }
        mocks.counters.set(key, kept);
        return [0, kept.length + 1];
      },
    ),
    zrem: vi.fn(async (key: string, member: string) => {
      mocks.zremCalls += 1;
      if (mocks.zremFailuresRemaining > 0) {
        mocks.zremFailuresRemaining -= 1;
        throw new Error('ECONNRESET');
      }
      if (mocks.zremFails) throw new Error('ECONNREFUSED');
      const slots = mocks.counters.get(key) ?? [];
      const kept = slots.filter((slot) => slot.member !== member);
      mocks.counters.set(key, kept);
      return slots.length - kept.length;
    }),
  },
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  __resetAutomationRateLimitForTests,
  checkAutomationRateLimit,
  refundAutomationRateLimit,
  resolveAutomationRateLimitConfig,
} from '../automation-rate-limit.service.js';
import { __resetDeferredAutomationRedisCleanupsForTests } from '../automation-redis-retry.js';

const NOW = 1_700_000_000_000;

describe('resolveAutomationRateLimitConfig', () => {
  it('defaults seguros sem env', () => {
    expect(resolveAutomationRateLimitConfig({})).toEqual({ maxPerWindow: 60, windowSeconds: 60 });
  });

  it('inválido/zero/negativo cai no default; abusivo é limitado ao teto', () => {
    expect(
      resolveAutomationRateLimitConfig({
        AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW: 'abc',
        AUTOMATION_RATE_LIMIT_WINDOW_SECONDS: '0',
      }),
    ).toEqual({ maxPerWindow: 60, windowSeconds: 60 });
    expect(
      resolveAutomationRateLimitConfig({
        AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW: '-5',
        AUTOMATION_RATE_LIMIT_WINDOW_SECONDS: '999999',
      }),
    ).toEqual({ maxPerWindow: 60, windowSeconds: 3600 });
    expect(
      resolveAutomationRateLimitConfig({
        AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW: '999999',
        AUTOMATION_RATE_LIMIT_WINDOW_SECONDS: '30',
      }),
    ).toEqual({ maxPerWindow: 10_000, windowSeconds: 30 });
  });
});

describe('checkAutomationRateLimit — Redis distribuído', () => {
  beforeEach(() => {
    mocks.redisConfigured = true;
    mocks.evalFails = false;
    mocks.zremFails = false;
    mocks.zremFailuresRemaining = 0;
    mocks.zremCalls = 0;
    mocks.counters.clear();
    __resetAutomationRateLimitForTests();
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '2';
    process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS = '60';
  });

  afterEach(() => {
    delete process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW;
    delete process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS;
  });

  it('dentro do limite permite; excesso nega com contagem/limite', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      count: 1,
      limit: 2,
      source: 'redis',
    });
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      count: 2,
    });
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
      count: 3,
      limit: 2,
      windowSeconds: 60,
    });
  });

  it('tenant e regra isolados: outra regra/outro tenant não consome a cota', async () => {
    await checkAutomationRateLimit({ organizationId: 'org-1', automationId: 'auto-1' }, NOW);
    await checkAutomationRateLimit({ organizationId: 'org-1', automationId: 'auto-1' }, NOW);
    await expect(
      checkAutomationRateLimit({ organizationId: 'org-1', automationId: 'auto-1' }, NOW),
    ).resolves.toMatchObject({ allowed: false });
    await expect(
      checkAutomationRateLimit({ organizationId: 'org-1', automationId: 'auto-2' }, NOW),
    ).resolves.toMatchObject({ allowed: true, count: 1 });
    await expect(
      checkAutomationRateLimit({ organizationId: 'org-2', automationId: 'auto-1' }, NOW),
    ).resolves.toMatchObject({ allowed: true, count: 1 });
  });

  it('janela seguinte volta a permitir (bucket novo)', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await checkAutomationRateLimit(input, NOW);
    await checkAutomationRateLimit(input, NOW);
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it('borda da janela fixa não permite 2×: burst no fim da janela segue negado no início da seguinte', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    // Limite 2/60s gasto no último instante da janela fixa [NOW, NOW+60s).
    await expect(checkAutomationRateLimit(input, NOW + 59_999)).resolves.toMatchObject({
      allowed: true,
    });
    await expect(checkAutomationRateLimit(input, NOW + 59_999)).resolves.toMatchObject({
      allowed: true,
    });
    // Janela fixa permitiria mais 2 aqui (4 em ~1s); a deslizante nega até expirar o burst.
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(checkAutomationRateLimit(input, NOW + 119_998)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(checkAutomationRateLimit(input, NOW + 119_999)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it('vaga libera conforme cada execução sai da janela (não tudo de uma vez)', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await checkAutomationRateLimit(input, NOW);
    await checkAutomationRateLimit(input, NOW + 30_000);
    await expect(checkAutomationRateLimit(input, NOW + 30_000)).resolves.toMatchObject({
      allowed: false,
    });
    // A primeira execução expira em NOW+60s: uma vaga, não duas.
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: true,
      count: 2,
    });
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: false,
    });
  });

  it('tentativa negada não persiste: não trava a janela além do contrato', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await checkAutomationRateLimit(input, NOW);
    await checkAutomationRateLimit(input, NOW);
    // Rajada de negadas no meio da janela não empurra a liberação para além de NOW+60s.
    for (let i = 0; i < 10; i += 1) {
      await expect(checkAutomationRateLimit(input, NOW + 30_000)).resolves.toMatchObject({
        allowed: false,
      });
    }
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
  });
});

describe('checkAutomationRateLimit — fallback por instância', () => {
  beforeEach(() => {
    mocks.counters.clear();
    __resetAutomationRateLimitForTests();
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '1';
    process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS = '60';
  });

  afterEach(() => {
    delete process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW;
    delete process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS;
  });

  it('sem Redis configurado, bound em memória nega o excesso e expira na janela seguinte', async () => {
    mocks.redisConfigured = false;
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      source: 'memory',
    });
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
      source: 'memory',
    });
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: true,
      count: 1,
      source: 'memory',
    });
  });

  it('fallback em memória também é deslizante: borda não permite 2× e negada não trava', async () => {
    mocks.redisConfigured = false;
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '2';
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await checkAutomationRateLimit(input, NOW + 59_999);
    await checkAutomationRateLimit(input, NOW + 59_999);
    await expect(checkAutomationRateLimit(input, NOW + 60_000)).resolves.toMatchObject({
      allowed: false,
      source: 'memory',
    });
    await expect(checkAutomationRateLimit(input, NOW + 119_999)).resolves.toMatchObject({
      allowed: true,
      count: 1,
      source: 'memory',
    });
  });

  it('Redis indisponível cai para o fallback em memória, sem liberar sem bound', async () => {
    mocks.redisConfigured = true;
    mocks.evalFails = true;
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      source: 'memory',
    });
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
      source: 'memory',
    });
  });
});

describe('refundAutomationRateLimit — estorno de vaga sem efeito', () => {
  beforeEach(() => {
    mocks.redisConfigured = true;
    mocks.evalFails = false;
    mocks.zremFails = false;
    mocks.zremFailuresRemaining = 0;
    mocks.zremCalls = 0;
    mocks.counters.clear();
    __resetAutomationRateLimitForTests();
    __resetDeferredAutomationRedisCleanupsForTests();
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '1';
    process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS = '60';
  });

  afterEach(() => {
    __resetDeferredAutomationRedisCleanupsForTests();
    vi.useRealTimers();
    delete process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW;
    delete process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS;
  });

  it('Redis: estorna só o membro exato e a vaga volta a caber na janela', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    const first = await checkAutomationRateLimit(input, NOW);
    expect(first).toMatchObject({ allowed: true, source: 'redis' });
    expect(first.member).toBeTruthy();
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
    });

    await expect(refundAutomationRateLimit(input, 'membro-alheio', 'redis')).resolves.toBe(
      'failed',
    );
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
    });

    await expect(refundAutomationRateLimit(input, first.member, 'redis')).resolves.toBe('refunded');
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it('Redis indisponível no estorno: agenda diferido sem lançar, vaga segue consumida até estornar', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    const first = await checkAutomationRateLimit(input, NOW);
    mocks.zremFails = true;
    await expect(refundAutomationRateLimit(input, first.member, 'redis')).resolves.toBe('deferred');
    expect(mocks.zremCalls).toBe(3);
    mocks.zremFails = false;
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
    });
  });

  it('falha transitória no estorno é retentada e devolve a vaga', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    const first = await checkAutomationRateLimit(input, NOW);
    mocks.zremFailuresRemaining = 1;
    await expect(refundAutomationRateLimit(input, first.member, 'redis')).resolves.toBe('refunded');
    expect(mocks.zremCalls).toBe(2);
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it('sucesso ambíguo no estorno: retry sem membro confirma vaga livre', async () => {
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    const first = await checkAutomationRateLimit(input, NOW);
    // Simula ZREM aplicado no servidor, mas resposta perdida: o membro some
    // antes do erro; o retry encontra 0 e não pode declarar cota consumida.
    mocks.counters.clear();
    mocks.zremFailuresRemaining = 1;
    await expect(refundAutomationRateLimit(input, first.member, 'redis')).resolves.toBe('refunded');
    expect(mocks.zremCalls).toBe(2);
  });

  it('outage além do retry curto agenda estorno diferido e devolve a vaga ao Redis voltar', async () => {
    vi.useFakeTimers();
    try {
      const input = { organizationId: 'org-1', automationId: 'auto-1' };
      const first = await checkAutomationRateLimit(input, NOW);
      mocks.zremFails = true;
      const refund = refundAutomationRateLimit(input, first.member, 'redis');
      await vi.advanceTimersByTimeAsync(400);
      await expect(refund).resolves.toBe('deferred');
      expect(mocks.zremCalls).toBe(3);

      mocks.zremFails = false;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mocks.zremCalls).toBe(4);
      await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
        allowed: true,
        count: 1,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('memória: estorna só o membro exato da instância', async () => {
    mocks.redisConfigured = false;
    const input = { organizationId: 'org-1', automationId: 'auto-1' };
    const first = await checkAutomationRateLimit(input, NOW);
    expect(first).toMatchObject({ allowed: true, source: 'memory' });
    await expect(refundAutomationRateLimit(input, 'membro-alheio', 'memory')).resolves.toBe(
      'failed',
    );
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(refundAutomationRateLimit(input, first.member, 'memory')).resolves.toBe(
      'refunded',
    );
    await expect(checkAutomationRateLimit(input, NOW)).resolves.toMatchObject({
      allowed: true,
      count: 1,
    });
    await expect(refundAutomationRateLimit(input, undefined, 'memory')).resolves.toBe('failed');
  });
});

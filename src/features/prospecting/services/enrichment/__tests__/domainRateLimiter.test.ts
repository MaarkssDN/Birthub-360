import { describe, expect, it } from 'vitest';
import { DomainRateLimiter } from '../domainRateLimiter.js';

function fakeClock() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
    sleeps,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('rate limit por domínio', () => {
  it('primeiro acesso é imediato, segundo espera o intervalo', async () => {
    const clock = fakeClock();
    const limiter = new DomainRateLimiter({ minIntervalMs: 1000, now: clock.now, sleep: clock.sleep });
    await limiter.acquire('empresa.exemplo.test');
    expect(clock.sleeps).toEqual([]);
    await limiter.acquire('empresa.exemplo.test');
    expect(clock.sleeps).toEqual([1000]);
  });

  it('hosts diferentes não se bloqueiam', async () => {
    const clock = fakeClock();
    const limiter = new DomainRateLimiter({ minIntervalMs: 1000, now: clock.now, sleep: clock.sleep });
    await limiter.acquire('a.exemplo.test');
    await limiter.acquire('b.exemplo.test');
    expect(clock.sleeps).toEqual([]);
    expect(limiter.trackedHosts()).toBe(2);
  });

  it('intervalo já decorrido não espera', async () => {
    const clock = fakeClock();
    const limiter = new DomainRateLimiter({ minIntervalMs: 1000, now: clock.now, sleep: clock.sleep });
    await limiter.acquire('empresa.exemplo.test');
    clock.advance(1500);
    await limiter.acquire('empresa.exemplo.test');
    expect(clock.sleeps).toEqual([]);
  });

  it('concorrentes do mesmo host saem em fila espaçada', async () => {
    const clock = fakeClock();
    const limiter = new DomainRateLimiter({ minIntervalMs: 1000, now: clock.now, sleep: clock.sleep });
    await Promise.all([
      limiter.acquire('empresa.exemplo.test'),
      limiter.acquire('empresa.exemplo.test'),
      limiter.acquire('empresa.exemplo.test'),
    ]);
    expect(clock.sleeps).toEqual([1000, 1000]);
  });
});

describe('rate limit — override Crawl-delay', () => {
  it('override maior espaça mais; menor não reduz o padrão', async () => {
    let now = 0;
    const sleeps: number[] = [];
    const limiter = new DomainRateLimiter({
      minIntervalMs: 1000,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    await limiter.acquire('empresa.exemplo.test');
    await limiter.acquire('empresa.exemplo.test', 5000);
    expect(sleeps).toEqual([5000]);
    await limiter.acquire('empresa.exemplo.test', 100);
    expect(sleeps).toEqual([5000, 1000]);
  });
});

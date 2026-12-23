/**
 * Gap de auditoria (05 — Prospecção): antes deste módulo não existia limite dedicado por provider
 * de prospecção (Apollo/Hunter) — só o rate limit genérico de rota HTTP. Cobre o núcleo puro do
 * token bucket (`tryConsumeToken`, testável sem fake timers — recebe `now` explicitamente, mesmo
 * padrão de `computeBackoffDelayMs`/`isEnrichmentFresh` já usados neste domínio) e a API de mais
 * alto nível (`checkProviderRateLimit`): bloqueia acima do limite/minuto configurado e libera de
 * novo depois que a janela permite recompor tokens.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkProviderRateLimit,
  DEFAULT_RATE_LIMIT_PER_MINUTE,
  getRateLimitPerMinute,
  type ProspectingRateLimitedProvider,
  resetProviderRateLimitersForTests,
  tryConsumeToken,
} from '../providerRateLimit.js';

beforeEach(() => {
  resetProviderRateLimitersForTests();
});

describe('tryConsumeToken (núcleo puro)', () => {
  it('permite consumir até a capacidade e bloqueia a chamada seguinte', () => {
    let bucket: { tokens: number; lastRefillMs: number } | undefined;
    const now = 0;

    for (let i = 0; i < 3; i++) {
      const outcome = tryConsumeToken(bucket, 3, now);
      bucket = outcome.bucket;
      expect(outcome.result.allowed).toBe(true);
    }

    const blocked = tryConsumeToken(bucket, 3, now);
    expect(blocked.result.allowed).toBe(false);
    expect(blocked.result.retryAfterMs).toBeGreaterThan(0);
  });

  it('libera de novo depois que o tempo suficiente passa para repor um token', () => {
    let bucket: { tokens: number; lastRefillMs: number } | undefined;
    const limitPerMinute = 60; // 1 token/segundo
    const t0 = 0;

    // Esvazia completamente o bucket (capacidade inicial = 60 tokens).
    for (let i = 0; i < 60; i++) {
      const outcome = tryConsumeToken(bucket, limitPerMinute, t0);
      bucket = outcome.bucket;
    }
    expect(tryConsumeToken(bucket, limitPerMinute, t0).result.allowed).toBe(false);

    // 1000ms depois, à taxa de 1 token/segundo, exatamente 1 token novo está disponível.
    const later = tryConsumeToken(bucket, limitPerMinute, t0 + 1000);
    expect(later.result.allowed).toBe(true);
    // E imediatamente depois de consumi-lo, a vaga seguinte volta a ser bloqueada.
    expect(tryConsumeToken(later.bucket, limitPerMinute, t0 + 1000).result.allowed).toBe(false);
  });

  it('limite fracionário < 1/min permite 1 chamada e repõe na taxa configurada (não bloqueia para sempre)', () => {
    // 0.5/min = 1 chamada a cada 2 minutos.
    const first = tryConsumeToken(undefined, 0.5, 0);
    expect(first.result.allowed).toBe(true);

    const blocked = tryConsumeToken(first.bucket, 0.5, 0);
    expect(blocked.result.allowed).toBe(false);
    expect(blocked.result.retryAfterMs).toBe(120_000);

    // Metade do caminho ainda não libera; no retryAfterMs prometido, libera.
    expect(tryConsumeToken(blocked.bucket, 0.5, 60_000).result.allowed).toBe(false);
    expect(tryConsumeToken(blocked.bucket, 0.5, 120_000).result.allowed).toBe(true);
  });

  it('limite <= 0 (ou não finito) desativa o limite — sempre permite', () => {
    expect(tryConsumeToken(undefined, 0, 0).result.allowed).toBe(true);
    expect(tryConsumeToken(undefined, -5, 0).result.allowed).toBe(true);
    expect(tryConsumeToken(undefined, NaN, 0).result.allowed).toBe(true);
  });
});

describe('getRateLimitPerMinute', () => {
  it('usa o default documentado quando a env var específica do provider não está setada', () => {
    expect(getRateLimitPerMinute('apollo', {})).toBe(DEFAULT_RATE_LIMIT_PER_MINUTE.apollo);
    expect(getRateLimitPerMinute('hunter', {})).toBe(DEFAULT_RATE_LIMIT_PER_MINUTE.hunter);
  });

  it('usa o valor configurado via env quando é um número válido', () => {
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '5' })).toBe(5);
    expect(getRateLimitPerMinute('hunter', { HUNTER_RATE_LIMIT_PER_MINUTE: '12' })).toBe(12);
  });

  it('ignora valor inválido (zero, negativo ou não numérico) e cai no default', () => {
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '0' })).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.apollo,
    );
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '-1' })).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.apollo,
    );
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: 'abc' })).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.apollo,
    );
  });
});

describe('checkProviderRateLimit', () => {
  it('bloqueia acima do limite configurado e devolve uma mensagem clara (não lança/derruba o chamador)', () => {
    const env = { APOLLO_RATE_LIMIT_PER_MINUTE: '2' };

    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(true);
    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(true);

    const blocked = checkProviderRateLimit('apollo', 0, env);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.message).toMatch(/apollo/i);
    expect(blocked.message).toMatch(/2\/min/);
  });

  it('libera a chamada de novo depois que passa tempo suficiente para repor um token', () => {
    const env = { APOLLO_RATE_LIMIT_PER_MINUTE: '60' }; // 1 token/segundo
    for (let i = 0; i < 60; i++) checkProviderRateLimit('apollo', 0, env);

    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(false);
    expect(checkProviderRateLimit('apollo', 1000, env).allowed).toBe(true);
  });

  it('env fracionária < 1/min não bloqueia a primeira chamada para sempre', () => {
    const env = { APOLLO_RATE_LIMIT_PER_MINUTE: '0.5' };
    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(true);
    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(false);
    expect(checkProviderRateLimit('apollo', 120_000, env).allowed).toBe(true);
  });

  it('mantém buckets independentes por provider — estourar o limite da Apollo não afeta o da Hunter', () => {
    const env = { APOLLO_RATE_LIMIT_PER_MINUTE: '1', HUNTER_RATE_LIMIT_PER_MINUTE: '1' };
    const providers: ProspectingRateLimitedProvider[] = ['apollo', 'hunter'];

    expect(checkProviderRateLimit(providers[0], 0, env).allowed).toBe(true);
    expect(checkProviderRateLimit(providers[0], 0, env).allowed).toBe(false);
    expect(checkProviderRateLimit(providers[1], 0, env).allowed).toBe(true);
  });
});

describe('getRateLimitPerMinute — env fora da faixa sã (58 ELISA, 10ª frente)', () => {
  it('limite fracionário < 1 é preservado com segurança (tryConsumeToken garante capacidade mínima 1)', () => {
    expect(getRateLimitPerMinute('hunter', { HUNTER_RATE_LIMIT_PER_MINUTE: '0.5' })).toBe(0.5);
  it('limite fracionário < 1 cai no default (não trava o bucket para sempre)', () => {
    expect(getRateLimitPerMinute('hunter', { HUNTER_RATE_LIMIT_PER_MINUTE: '0.5' })).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.hunter,
    );
  });

  it('limite absurdo é limitado ao teto', () => {
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '999999' })).toBe(
      10_000,
    );
describe('tryConsumeToken — bordas', () => {
  it('limite fracionário (<1/min) não bloqueia para sempre', () => {
    const first = tryConsumeToken(undefined, 0.5, 0);
    expect(first.result.allowed).toBe(true);
    const second = tryConsumeToken(first.bucket, 0.5, 0);
    expect(second.result.allowed).toBe(false);
    // Após 2 minutos o token fracionário acumulou 1 inteiro.
    const third = tryConsumeToken(second.bucket, 0.5, 120_000);
    expect(third.result.allowed).toBe(true);
  it('relógio para trás não gera refill duplicado', () => {
    const bucket = { tokens: 0, lastRefillMs: 60_000 };
    const skewed = tryConsumeToken(bucket, 60, 30_000);
    expect(skewed.result.allowed).toBe(false);
    expect(skewed.bucket.lastRefillMs).toBe(60_000);
    const next = tryConsumeToken(skewed.bucket, 60, 61_000);
    expect(next.result.allowed).toBe(true);
    expect(next.bucket.tokens).toBeCloseTo(0, 5);
  });
});

/**
 * FIX-PROSPECCAO-55: artefato de cópia (fullwidth/zero-width) não pode furar o rate limit
 * proativo de provider — provider em variante fragmentava o bucket (rajada nova), env com
 * dígito fullwidth caía no default frouxo e limite textual desligava o bucket (fail-open).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkProviderRateLimit,
  DEFAULT_RATE_LIMIT_PER_MINUTE,
  getRateLimitPerMinute,
  resetProviderRateLimitersForTests,
  tryConsumeToken,
} from '../providerRateLimit.js';

beforeEach(() => {
  resetProviderRateLimitersForTests();
});

describe('providerRateLimit com artefato de cópia', () => {
  it('provider em variante compartilha o bucket e o limite do provider limpo', () => {
    const env = { APOLLO_RATE_LIMIT_PER_MINUTE: '1' };
    expect(checkProviderRateLimit('apollo', 0, env).allowed).toBe(true);
    // Mesma rajada, outra grafia: sem normalizar, ganhava bucket novo e passava.
    const blocked = checkProviderRateLimit('ａｐｏｌｌｏ\ufeff' as never, 0, env);
    expect(blocked.allowed).toBe(false);
    expect(blocked.message).toMatch(/apollo/);
    expect(blocked.message).toMatch(/1\/min/);
  });

  it('env com dígito fullwidth/vírgula e chave em variante casa o valor configurado', () => {
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '５' })).toBe(5);
    expect(getRateLimitPerMinute('hunter', { HUNTER_RATE_LIMIT_PER_MINUTE: '０,５' })).toBe(0.5);
    expect(
      getRateLimitPerMinute('github', {
        ＧＩＴＨＵＢ＿ＲＡＴＥ＿ＬＩＭＩＴ＿ＰＥＲ＿ＭＩＮＵＴＥ: '３',
      }),
    ).toBe(3);
    // Só-invisível segue inválido e cai no default, sem inventar limite.
    expect(getRateLimitPerMinute('apollo', { APOLLO_RATE_LIMIT_PER_MINUTE: '\u200b\ufeff' })).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.apollo,
    );
  });

  it('limite/now/bucket textuais em variante não desligam o bucket', () => {
    const first = tryConsumeToken(undefined, '２' as never, '０' as never);
    expect(first.result.allowed).toBe(true);
    const second = tryConsumeToken({ tokens: '１', lastRefillMs: '０' } as never, '２' as never, 0);
    expect(second.result.allowed).toBe(true);
    const blocked = tryConsumeToken(second.bucket, '２' as never, 0);
    expect(blocked.result.allowed).toBe(false);
    expect(blocked.result.retryAfterMs).toBeGreaterThan(0);
  });

  it('provider só-invisível/desconhecido não ganha passe livre', () => {
    const env = {};
    // Sem normalizar, provider desconhecido lia env do GitHub e default undefined:
    // limite não finito = sempre permitido. Agora cai no teto mais restritivo (8/min).
    for (let i = 0; i < DEFAULT_RATE_LIMIT_PER_MINUTE.github; i++) {
      expect(checkProviderRateLimit('\u200b\ufeff' as never, 0, env).allowed).toBe(true);
    }
    expect(checkProviderRateLimit('\u200b' as never, 0, env).allowed).toBe(false);
    expect(getRateLimitPerMinute('desconhecido' as never, env)).toBe(
      DEFAULT_RATE_LIMIT_PER_MINUTE.github,
    );
  });
});

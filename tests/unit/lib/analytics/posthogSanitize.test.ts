import { describe, expect, it } from 'vitest';
import { sanitizePostHogProperties } from '../../../../src/lib/analytics/posthog-client.js';

/**
 * PEND-186 (Agente 88): sanitize_properties do PostHog descarta chaves sensíveis e
 * redacta padrões (JWT/Bearer, CPF, cartão, params de URL) em qualquer string.
 */
describe('sanitizePostHogProperties (PEND-186)', () => {
  it('substitui valores de chaves sensíveis por [REDACTED]', () => {
    const out = sanitizePostHogProperties({
      token: 'abc',
      user_email: 'u@x.com',
      plan: 'pro',
      nested: { authorization: 'Bearer x', ok: 1 },
    });

    expect(out.token).toBe('[REDACTED]');
    expect(out.user_email).toBe('[REDACTED]');
    expect(out.plan).toBe('pro');
    expect((out.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
  });

  it('redige JWT/Bearer e CPF dentro de strings de valores seguros', () => {
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig'].join('.');
    const out = sanitizePostHogProperties({
      error_message: `falha Bearer abc.def.ghi jwt=${jwt} doc=123.456.789-09`,
      current_url: 'https://app.x/cb?code=oauth-1&tab=ok',
    });

    expect(out.error_message as string).not.toContain('abc.def.ghi');
    expect(out.error_message as string).not.toContain(jwt);
    expect(out.error_message as string).not.toContain('123.456.789-09');
    expect(out.current_url as string).not.toContain('oauth-1');
    expect(out.current_url as string).toContain('tab=ok');
  });
});

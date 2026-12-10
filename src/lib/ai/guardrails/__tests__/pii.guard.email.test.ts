import { describe, expect, it } from 'vitest';
import { detectPII, findEmailSpans, redactPII } from '../pii.guard.js';

describe('pii.guard — e-mail sem backtracking (CodeQL js/polynomial-redos)', () => {
  it('detecta e-mail externo e redige', () => {
    expect(detectPII('fale com maria.silva+x@empresa.com.br hoje').blocked).toBe(true);
    expect(redactPII('fale com maria@empresa.com.br hoje').redacted).toBe(
      'fale com [EMAIL_REDACTED] hoje',
    );
  });

  it('mantém domínios permitidos e placeholders', () => {
    expect(detectPII('a@example.com e seu@email.com e x@birthhub360.com.br').blocked).toBe(false);
    const r = redactPII('a@example.com, b@gmail.com');
    expect(r.redacted).toBe('a@example.com, [EMAIL_REDACTED]');
  });

  it('mesma semântica da regex original em casos de borda', () => {
    const orig = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    const samples = [
      'a@b.co',
      'a@b.c',
      '@b.com',
      'a@.com',
      'a@b..com',
      'a@b.com.',
      'x a@b.com1y c@d.org-z',
      'a@b.c1.com',
      'a@b@c.com',
      'u.s-e_r%1+2@sub.dom-ain.co.uk!',
      'a@b.123',
      'a@-.ab',
      'ab@cd.e.fg',
      'a@a.aa@b.bb',
      '--@--.--',
      'user@host.com,other@host.org',
    ];
    for (const s of samples) {
      const expected = s.match(orig) ?? [];
      const got = findEmailSpans(s).map((p) => s.slice(p.start, p.end));
      expect(got, s).toEqual(expected);
    }
  });

  it('entrada longa maliciosa roda em tempo linear', () => {
    const N = 200_000;
    const inputs = [
      'a'.repeat(N),
      '1'.repeat(N) + 'x',
      `a@${'a.'.repeat(N / 2)}`,
      '@'.repeat(N),
      'a@'.repeat(N / 2),
      `${'a'.repeat(N)}@${'b'.repeat(N)}`,
    ];
    for (const input of inputs) {
      const t = Date.now();
      detectPII(input);
      redactPII(input);
      expect(Date.now() - t).toBeLessThan(1500);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { detectPII, findEmailSpans, redactPII } from '../pii.guard.js';

// Orçamento absoluto apertado de relógio de parede é flaky sob carga da suíte
// completa (medição 16/12/2026: mesmo código mediu 995 ms isolado e 9.799 ms
// sob carga do lote de agentes, ~10x de inflação). Mediana de 3 execuções
// (com warmup) + teto de sanidade generoso mantém a proteção: regressão
// quadrática/ReDoS nessas entradas estoura o teto por ordens de magnitude,
// enquanto contenção de CPU não reprova código linear.
function medianMs<T>(run: () => T): { value: T; ms: number } {
  let value = run(); // warmup (JIT/caches)
  const samples: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    value = run();
    samples.push(performance.now() - t);
  }
  return { value, ms: [...samples].sort((a, b) => a - b)[1] };
}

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
      const { ms } = medianMs(() => {
        detectPII(input);
        redactPII(input);
      });
      expect(ms).toBeLessThan(10_000);
    }
  }, 60_000);
});

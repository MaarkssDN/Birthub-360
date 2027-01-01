import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Rota A C5 (Vic 27): medição de propagação entre 2 réplicas, fail-closed 100%.
// Sem SLA numérico prometido — critério é zero fail-open + distribuição completa.
describe('medição rota A C5', () => {
  it('2 réplicas × 3 cenários, n>=100, zero fail-open', () => {
    const out = execFileSync(
      process.execPath,
      ['scripts/feature-flags/measure-refresh-c5.mjs', '200'],
      { encoding: 'utf8', timeout: 60_000 },
    );
    expect(out).toContain('ROTA-A OK failOpen=0');
    for (const scenario of ['override-toggle', 'kill-switch-restart', 'db-fail-closed']) {
      for (const replica of [0, 1]) {
        expect(out).toContain(`${scenario} replica${replica} n=200`);
      }
    }
    expect(out).toMatch(/p50=.*p90=.*p95=.*p99=.*max=/);
  });
});

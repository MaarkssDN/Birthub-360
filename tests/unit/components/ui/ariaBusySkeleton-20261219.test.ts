import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('skeleton/loading aria-busy (Ema 32, 2026-12-19)', () => {
  it('OperationalStateContainer loading anuncia status ocupado e esconde skeleton', () => {
    const src = read('src/components/ui/OperationalStateContainer.tsx');
    expect(src).toContain('role="status"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('aria-busy="true"');
    expect(src).toContain('<span className="sr-only">Carregando…</span>');
    expect(src).toContain('<div aria-hidden="true">{loadingSkeleton');
  });

  it('Skeleton base é decorativo por padrão (container anuncia)', () => {
    const src = read('src/components/ui/Skeleton.tsx');
    expect(src).toContain('aria-hidden="true"');
  });

  it('estados canônicos já tinham status+busy (sem regressão)', () => {
    for (const p of [
      'src/components/feedback/LoadingState.tsx',
      'src/components/states/v2/LoadingStateV2.tsx',
    ]) {
      const src = read(p);
      expect(src).toContain('aria-busy="true"');
      expect(src).toContain('role="status"');
    }
  });
});

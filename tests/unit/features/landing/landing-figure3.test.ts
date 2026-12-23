import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('landing figure3 (id4142)', () => {
  it('CommandCenter é figure nomeada pela figcaption sr-only', () => {
    const src = read('src/features/landing/pages/landing360/Landing360CommandCenter.tsx');
    expect(src).toContain('<figure className="b360-shell b360-dashboard-layout" aria-labelledby={captionId}>');
    expect(src).toContain('<figcaption id={captionId} className="sr-only">');
    expect(src).toContain('Painel Command Center ilustrativo');
  });

  it('banner demonstrativo associado à seção destaques', () => {
    const src = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
    expect(src).toContain('aria-describedby={disclaimerId}');
    expect(src).toContain('<div id={disclaimerId} className="b360-demo-disclaimer-banner">');
  });

  it('B360 tem fallback textual sr-only e canvas aria-hidden', () => {
    const src = read('src/features/landing/components/B360UnifiedPipelineFlow.tsx');
    expect(src.match(/aria-describedby=\{fallbackId\}/g)).toHaveLength(2);
    expect(src.match(/<p id=\{fallbackId\} className="sr-only">/g)).toHaveLength(2);
    expect(src).toContain('Eventos exibidos são ilustrativos.');
    expect(src).toContain('className="b360-unified-pipeline-canvas" aria-hidden="true"');
  });
});

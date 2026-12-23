import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// RES-064: divulgação da landing é decisão separada (DEC-06/DEC-07).
// Sem indexação e sem claims públicos de garantia/gratuidade até lá.
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('RES-064 — claims públicos e SEO da landing', () => {
  it('index.html bloqueia indexação (noindex, nofollow)', () => {
    expect(read('index.html')).toContain('<meta name="robots" content="noindex, nofollow" />');
  });

  it('landing não promete garantia de integridade nem demonstração gratuita', () => {
    const sources = [
      'src/features/landing/components/pillars/PillarRegistry.tsx',
      'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
    ]
      .map(read)
      .join('\n');
    expect(sources).not.toContain('Garantia de integridade');
    expect(sources).not.toContain('Garantir Demonstração Gratuita');
    expect(sources).not.toContain('Garantias de segurança');
  });
});

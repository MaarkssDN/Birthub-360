import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const landingDir = join(process.cwd(), 'src/features/landing');
const read = (rel: string) => readFileSync(join(landingDir, rel), 'utf8');

describe('landing alt redundante (id3839)', () => {
  it('logos de integração são decorativos (nome já está em texto adjacente)', () => {
    const act2 = read('luxury/components/Act2Dissonance.tsx');
    expect(act2).toContain('alt=""');
    expect(act2).not.toContain('alt={item.name}');
    const publicPage = read('pages/landing360/Landing360PublicPage.tsx');
    expect(publicPage).toContain('<img src={integ.icon} alt="" aria-hidden="true" />');
    expect(publicPage).not.toContain('logo`}');
  });

  it('BH360LogoMark decorativo nos usos com wordmark; standalone mantém title', () => {
    const data = read('pages/landing360/landing360.data.tsx');
    expect(data).toContain('decorative = false');
    expect(data).toContain("title={decorative ? undefined : 'Birth Hub 360°'}");
    for (const rel of [
      'pages/landing360/Landing360CommandCenter.tsx',
      'pages/landing360/Landing360Footer.tsx',
      'pages/landing360/Landing360Topbar.tsx',
    ]) {
      const source = read(rel);
      const uses = source.match(/<BH360LogoMark[^>]*>/g) ?? [];
      expect(uses.length, rel).toBeGreaterThan(0);
      for (const use of uses) expect(use, rel).toContain('decorative');
    }
    // Login standalone: sem wordmark adjacente, title informativo preservado.
    expect(read('pages/landing360/Landing360Login.tsx')).toContain('<BH360LogoMark size={46} />');
  });

  it('svg Google/Microsoft e canvas pipeline ocultos de tecnologia assistiva', () => {
    const login = read('pages/landing360/Landing360Login.tsx');
    expect(login).toContain('viewBox="0 0 24 24" aria-hidden="true" focusable="false"');
    expect(login).toContain('viewBox="0 0 23 23" aria-hidden="true" focusable="false"');
    expect(read('components/B360UnifiedPipelineFlow.tsx')).toContain(
      'className="b360-unified-pipeline-canvas" aria-hidden="true"',
    );
  });
});

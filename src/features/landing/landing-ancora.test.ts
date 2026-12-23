import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('scroll interno como âncora (id3870 C)', () => {
  it('Luxury: CTAs #acesso são âncoras e o alvo existe', () => {
    const act1 = read('src/features/landing/luxury/components/Act1Hero.tsx');
    const hud = read('src/features/landing/luxury/components/LuxuryHeaderHUD.tsx');
    const portal = read('src/features/landing/luxury/components/Act6PrivatePortal.tsx');
    const page = read('src/features/landing/luxury/LuxuryLandingPage.tsx');
    expect(act1).toContain('href="#acesso"');
    expect(hud).toContain('href="#acesso"');
    expect(portal).toContain('id="acesso"');
    expect(page).not.toContain('scrollIntoView');
    expect(page).not.toContain('onOpenPrivateAccess');
  });

  it('MagneticButton com href renderiza <a> e preserva clique modificado', () => {
    const btn = read('src/features/landing/luxury/components/MagneticButton.tsx');
    expect(btn).toContain('<motion.a');
    expect(btn).toContain('href={href}');
    expect(btn).toContain('e.metaKey');
    expect(btn).toContain('<motion.button');
  });

  it('voltar ao topo é âncora para #main-content com alvo único', () => {
    const landing = read('src/features/landing/pages/Landing360.tsx');
    const impeccable = read('src/features/landing/pages/Landing360Impeccable.tsx');
    for (const src of [landing, impeccable]) {
      expect(src).toContain('href="#main-content"');
      expect(src.match(/id="main-content"/g)).toHaveLength(1);
    }
    expect(landing).not.toContain('className="btn-floating-top"\n          aria-label="Voltar ao topo da página"\n          title="Voltar ao topo"\n        >\n          <ArrowUp className="w-5 h-5" />\n        </button>');
    expect(impeccable).not.toContain("onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}");
  });
});

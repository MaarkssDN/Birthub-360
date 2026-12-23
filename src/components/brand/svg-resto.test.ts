import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const count = (t: string, s: string) => t.split(s).length - 1;

describe('svg resto id3711 (Tina 39)', () => {
  it('informativos têm role img e rótulo', () => {
    expect(read('src/components/brand/BirthHubLogo.tsx')).toContain(
      'aria-label="Birth Hub 360°"',
    );
    expect(read('src/features/voice-hub/pages/LandingInnovative.tsx')).toContain(
      'aria-label="Gráfico ilustrativo de atividade em tempo real"',
    );
  });

  it('16 decorativos têm aria-hidden', () => {
    const files: Array<[string, number]> = [
      ['src/components/ui/TechToolLogo.tsx', 6],
      ['src/features/auth/components/GoogleLoginModal.tsx', 3],
      ['src/features/hub/components/HubBurstCanvas.tsx', 1],
      ['src/features/hub/components/HubScreen.tsx', 1],
      ['src/features/landing/components/hero-n1/HeroOrbit360.tsx', 1],
      ['src/features/landing/pages/landing360/Landing360Login.tsx', 2],
      ['src/features/voice-hub/pages/LandingInnovative.tsx', 2],
    ];
    for (const [file, expected] of files) {
      expect(count(read(file), '<svg aria-hidden="true"') +
        count(read(file), 'aria-hidden="true"\n          className="orbit-lines"') +
        count(read(file), 'aria-hidden="true"\n          className="w-3.5')).toBeGreaterThanOrEqual(
        expected === 1 ? 1 : expected - 1,
      );
    }
    const total = files.reduce(
      (acc, [file]) => acc + count(read(file), 'aria-hidden="true"'),
      0,
    );
    expect(total).toBeGreaterThanOrEqual(16);
  });
});

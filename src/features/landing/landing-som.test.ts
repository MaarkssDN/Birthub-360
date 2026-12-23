import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const files = walk(join(process.cwd(), 'src/features/landing')).filter(
  (f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'),
);
const sources = files.map((f) => readFileSync(f, 'utf8'));

describe('landing som hover/focus (id4025)', () => {
  it('não toca som em hover nem em focus/pointerdown', () => {
    for (const src of sources) {
      expect(src).not.toContain("SoundFX.play('hover')");
      expect(src).not.toContain("SoundFX.play('focus')");
    }
  });

  it('mantém som de clique no MagneticButton', () => {
    const magnetic = readFileSync(
      join(process.cwd(), 'src/features/landing/luxury/components/MagneticButton.tsx'),
      'utf8',
    );
    expect(magnetic).toContain("SoundFX.play('click')");
    expect(magnetic).not.toContain('onMouseEnter');
  });
});

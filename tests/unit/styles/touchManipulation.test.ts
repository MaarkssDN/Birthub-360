import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/globals.css', 'utf8');

describe('touch-manipulation na base (id4319)', () => {
  it('controles interativos declaram touch-action: manipulation', () => {
    const block = css.match(
      /button,\s*a,\s*input,\s*select,\s*textarea,\s*label,\s*summary,[\s\S]*?\{([^}]*)\}/,
    );
    expect(block).not.toBeNull();
    expect(block?.[1]).toContain('touch-action: manipulation;');
  });

  it('cobre papéis interativos ARIA', () => {
    for (const role of ['button', 'tab', 'switch', 'checkbox', 'radio', 'menuitem', 'option']) {
      expect(css).toContain(`[role="${role}"]`);
    }
  });

  it('não bloqueia pinch-zoom nem rolagem (sem touch-action: none na base)', () => {
    const base = css.slice(css.indexOf('@layer base'), css.indexOf('@layer components'));
    expect(base).not.toContain('touch-action: none');
    expect(base).not.toContain('user-scalable');
  });
});

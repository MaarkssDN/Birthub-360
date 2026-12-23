import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  path.resolve(__dirname, 'Landing360PublicPage.tsx'),
  'utf8',
);

describe('Landing360PublicPage chips de equipe (gap id3737)', () => {
  it('agrupa os chips em fieldset com legend', () => {
    expect(source).toContain('<fieldset');
    expect(source).toContain('<legend');
    expect(source).toContain('Tamanho da Equipe Comercial');
    expect(source).not.toContain(
      '<label className="block text-xs font-mono text-slate-300 mb-1.5">\n                      Tamanho da Equipe Comercial',
    );
  });

  it('expõe o chip selecionado com aria-pressed', () => {
    expect(source).toContain('aria-pressed={leadForm.equipe === sz}');
    expect(source).toContain("className={`b360-chip-btn ${leadForm.equipe === sz ? 'active' : ''}`}");
  });
});

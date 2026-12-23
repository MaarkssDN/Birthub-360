import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const footer = read('src/features/landing/pages/landing360/Landing360Footer.tsx');
const login = read('src/features/landing/pages/landing360/Landing360Login.tsx');
const publicPage = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
const commandCenter = read('src/features/landing/pages/landing360/Landing360CommandCenter.tsx');

describe('emoji/glifos decorativos na landing (id4101)', () => {
  it('emoji reais fora da árvore acessível, nome pelo texto adjacente', () => {
    expect(footer).toContain('<span aria-hidden="true">🧪</span> Experimento A/B:');
    expect(login).toContain('<span aria-hidden="true">⚡</span> Preencher demonstração');
    expect(publicPage.match(/b360-problem-icon" aria-hidden="true">❌/g)).toHaveLength(3);
  });

  it('glifos de botão/status decorativos, sem duplicar o ⌘ do head 5009658e', () => {
    for (const glyph of ['✧', '▦', '◎', '◈', '◉', '●']) {
      expect(commandCenter).toContain(`<span aria-hidden="true">${glyph}</span>`);
    }
    expect(publicPage).toContain('<span aria-hidden="true">✓</span>');
    expect(publicPage).not.toMatch(/^\s+✓$/m);
  });
});

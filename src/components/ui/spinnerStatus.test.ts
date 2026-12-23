import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

describe('spinner status (id4104)', () => {
  it('AIContextPopover anuncia análise e oculta o spinner', () => {
    const src = read('./AIContextPopover.tsx');
    expect(src).toContain('<div role="status"');
    expect(src).toContain('<Loader2 aria-hidden="true"');
    expect(src).toContain('Analisando com IA…');
  });

  it('LiveStatsWidget anuncia conexão e oculta os ícones', () => {
    const src = read('./LiveStatsWidget.tsx');
    expect(src).toContain('<Loader2 aria-hidden="true"');
    expect(src).toContain('<span role="status">');
  });

  it('AIEmailGenerator oculta ícones e marca aria-busy ao gerar', () => {
    const src = read('./AIEmailGenerator.tsx');
    expect(src.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(src.match(/aria-busy=\{generating \|\| undefined\}/g)).toHaveLength(2);
  });
});

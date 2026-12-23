import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(`src/components/ui/${f}`, 'utf8');

describe('switch/toggle aria (Célia 33)', () => {
  it('Toggle canônico mantém role=switch + aria-checked e liga description', () => {
    const s = read('Toggle.tsx');
    expect(s).toContain('role="switch"');
    expect(s).toContain('aria-checked={checked}');
    expect(s).toContain('aria-describedby={description');
  });
  it('ThemeSwitcher segmentado expõe aria-pressed e QuickThemeToggle tem aria-label', () => {
    const s = read('ThemeSwitcher.tsx');
    expect(s).toContain('aria-label="Estilo visual"');
    expect(s).toContain('aria-pressed={currentStyle === style.value}');
    expect(s).toContain('aria-label={`Mudar estilo (atual: ${currentStyle})`}');
  });
  it('PricingSection ciclo de faturamento expõe grupo e aria-pressed', () => {
    const s = read('PricingSection.tsx');
    expect(s).toContain('aria-label="Ciclo de faturamento"');
    expect(s).toContain("aria-pressed={billingCycle === 'monthly'}");
    expect(s).toContain("aria-pressed={billingCycle === 'annual'}");
  });
});

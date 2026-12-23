import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(process.cwd(), 'src/features/dashboard/components/AIConfigCenter.tsx'),
  'utf8',
);

describe('AIConfigCenter range alvo/nome (Ema, id4351)', () => {
  it('nome acessível único por ferramenta, sem valor embutido', () => {
    expect(src).toContain('aria-label={`Temperatura de ${tool.label}`}');
    expect(src).toContain('id={`ai-temperature-${tool.key}`}');
    expect(src).toContain('name={`ai-temperature-${tool.key}`}');
  });

  it('alvo de toque de 44px (h-11) em largura total', () => {
    expect(src).toContain('className="accent-brand h-11 w-full cursor-pointer"');
  });

  it('preserva aria-valuetext do head anterior', () => {
    expect(src).toContain('aria-valuetext={`Temperatura ${setting.temperature');
  });
});

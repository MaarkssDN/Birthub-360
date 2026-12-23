import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');

describe('Button/AuroraButton/v2-Button target size mínimo 44px', () => {
  it('Button: todos os tamanhos h-11 preservando escala de texto', () => {
    const source = read('Button.tsx');
    for (const size of [
      "default: 'h-11 px-4 py-2'",
      "sm: 'h-11 px-3 text-xs rounded-xl'",
      "lg: 'h-11 px-6 text-sm rounded-2xl'",
      "pill: 'h-11 px-6",
      "'pill-sm': 'h-11 px-4 text-xs",
      "icon: 'h-11 w-11",
      "'icon-sm': 'h-11 w-11",
      "'icon-lg': 'h-11 w-11",
    ]) {
      expect(source).toContain(size);
    }
    expect(source).not.toMatch(/(?:default|sm|pill|icon)[^:]*: 'h-(?:8|9|10)\b/);
  });

  it('AuroraButton small: alvo externo min-h 44px, texto xs preservado', () => {
    const source = read('AuroraButton.tsx');
    expect(source).toContain("isSmall ? 'min-h-[44px]' : 'min-h-[54px]'");
    expect(source).toContain("isSmall ? 'min-h-[38px] px-5 text-xs'");
    expect(source).not.toContain('min-h-[40px]');
    expect(source).not.toContain('min-h-[36px]');
  });

  it('v2/Button: todos os tamanhos h-11', () => {
    const source = read('v2/Button.tsx');
    for (const size of [
      "default: 'h-11 px-4 py-2'",
      "sm: 'h-11 rounded-md px-3'",
      "lg: 'h-11 rounded-md px-8'",
      "icon: 'h-11 w-11'",
    ]) {
      expect(source).toContain(size);
    }
    expect(source).not.toMatch(/(?:default|sm|icon): 'h-(?:9|10)\b/);
  });
});

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'GamificationWidget.tsx'),
  'utf8',
);

describe('GamificationWidget aria-pressed som (id4106)', () => {
  it('botão de som expõe estado com aria-pressed ligado a soundActive', () => {
    expect(source).toContain('aria-pressed={soundActive}');
  });

  it('aria-label dinâmico ativar/desativar conforme estado', () => {
    expect(source).toContain("'Desativar efeitos sonoros'");
    expect(source).toContain("'Ativar efeitos sonoros'");
  });
});

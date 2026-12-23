import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(
  path.join(
    process.cwd(),
    'src/features/voice-hub/pages/Dashboard/Organization.tsx',
  ),
  'utf8',
);

describe('input de cor da marca (H30 id4371)', () => {
  it('tem alvo de toque de 44px e foco visível declarado', () => {
    expect(source).toContain('type="color"');
    expect(source).toMatch(/type="color"[\s\S]*?className="h-11 w-20[^"]*focus-visible:ring-2/);
    expect(source).not.toContain('className="h-10 w-20');
  });

  it('liga o texto de ajuda via aria-describedby e tem name', () => {
    expect(source).toContain('name="cor-marca"');
    expect(source).toContain('aria-describedby={`${fieldId}-cor-ajuda`}');
    expect(source).toContain('<p id={`${fieldId}-cor-ajuda`}');
  });

  it('mantém label associado ao input', () => {
    expect(source).toContain('htmlFor={`${fieldId}-cor`}');
    expect(source).toContain('id={`${fieldId}-cor`}');
  });
});

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'CommercialIntelligenceHub.tsx'),
  'utf8',
);

describe('CommercialIntelligenceHub landmark', () => {
  it('não renderiza <main> próprio (o shell já fornece o landmark main)', () => {
    expect(source).not.toMatch(/<main[\s>]/);
    expect(source).not.toContain('</main>');
  });

  it('preserva as classes do container raiz no <div>', () => {
    expect(source).toContain(
      '<div className="p06-surface mx-auto w-full max-w-[92rem] flex-1 space-y-5 overflow-y-auto p-4 md:p-8">',
    );
  });
});

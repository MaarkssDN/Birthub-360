import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Regressão id3752: focus:ring-1 fraco (também no mouse) elevado a
// focus-visible:ring-2 nos 3 arquivos mapeados — 9 ocorrências no total.
const cases: Array<[string, number]> = [
  ['AIEmailGenerator.tsx', 3],
  ['ModuleAgentWidget.tsx', 4],
  ['Pagination.tsx', 2],
];

describe('focus ring visível (id3752)', () => {
  it.each(cases)('%s sem focus:ring-1 e com %i focus-visible:ring-2', (file, expected) => {
    const source = readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');
    expect(source).not.toContain('focus:ring-1');
    expect(source.match(/focus-visible:ring-2/g)).toHaveLength(expected);
  });
});

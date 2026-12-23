import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const cases: Array<[string, string[]]> = [
  [
    'Input.tsx',
    [
      "default: 'h-11 px-4 py-2 text-sm'",
      "sm: 'h-11 px-3 py-1 text-xs'",
      "md: 'h-11 px-3 py-1.5 text-sm'",
      "lg: 'h-11 px-4 py-2.5 text-base'",
    ],
  ],
  [
    'Select.tsx',
    [
      "default: 'h-11 px-3 py-2'",
      "sm: 'h-11 px-2.5 py-1 text-xs'",
      "md: 'h-11 px-3 py-1.5'",
      "lg: 'h-11 px-4 py-2.5 text-base'",
    ],
  ],
  [
    'CyberInput.tsx',
    ["sm: 'h-11 px-3 text-sm'", "md: 'h-11 px-4 text-base'", "lg: 'h-12 px-5 text-lg'"],
  ],
];

describe('Input/Select/CyberInput target size mínimo 44px', () => {
  it.each(cases)('%s: todos os tamanhos h-11+ preservando padding/fonte', (file, sizes) => {
    const source = readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');
    for (const size of sizes) {
      expect(source).toContain(size);
    }
    expect(source).not.toMatch(/'(?:default|sm|md): 'h-(?:8|9|10)\b/);
    expect(source).not.toMatch(/(?:sm|md): 'h-(?:8|9|10)\b/);
  });
});

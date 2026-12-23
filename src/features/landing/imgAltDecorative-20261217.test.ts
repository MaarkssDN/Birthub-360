import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Grades de integrações da landing: o nome já está visível ao lado do logo
// (span/h3 adjacente). alt repetindo o nome faz o leitor de tela anunciar
// duas vezes; logo decorativo deve ter alt="".
const cases = [
  {
    file: 'src/features/landing/luxury/components/Act2Dissonance.tsx',
    redundant: 'alt={item.name}',
  },
  {
    file: 'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
    redundant: 'alt={`${integ.name} logo`}',
  },
];

describe('img alt decorativo nas grades de integrações (Tina 39)', () => {
  it.each(cases)('$file não repete o nome visível no alt', ({ file, redundant }) => {
    const source = readFileSync(file, 'utf8');
    expect(source).not.toContain(redundant);
    expect(source).toContain('alt=""');
  });
});

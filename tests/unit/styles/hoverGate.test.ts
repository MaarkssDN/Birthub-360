import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

// id4379: CSS cru sem gate de capacidade de hover — em toque o :hover gruda
// (sticky hover) e transform/reveal ficam presos até tocar fora. As regras
// :hover de globals.css vivem em @media (hover: hover) and (pointer: fine),
// mesmo critério que o Tailwind aplica aos utilitários hover:. Exceção
// deliberada: ::-webkit-scrollbar-thumb:hover, inócuo sem mouse.

const css = readFileSync(resolve(process.cwd(), 'src/styles/globals.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

type Rule = { selector: string; ancestors: string[] };

function collectRules(source: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  let prelude = '';
  for (const ch of source) {
    if (ch === '{') {
      const head = prelude.trim().replace(/\s+/g, ' ');
      if (head && !head.startsWith('@')) rules.push({ selector: head, ancestors: [...stack] });
      stack.push(head);
      prelude = '';
    } else if (ch === '}') {
      stack.pop();
      prelude = '';
    } else if (ch === ';') {
      prelude = '';
    } else {
      prelude += ch;
    }
  }
  return rules;
}

const GATE = '@media (hover: hover) and (pointer: fine)';
const hoverRules = collectRules(css).filter((r) => r.selector.includes(':hover'));

describe('globals.css — hover gate (id4379)', () => {
  it('toda regra :hover está dentro do gate, exceto scrollbar thumb', () => {
    const ungated = hoverRules.filter(
      (r) => !r.selector.includes('::-webkit-scrollbar-thumb') && !r.ancestors.includes(GATE),
    );
    expect(ungated.map((r) => r.selector)).toEqual([]);
  });

  it('cobre as regras de transform/reveal conhecidas', () => {
    const gated = hoverRules.filter((r) => r.ancestors.includes(GATE)).map((r) => r.selector);
    for (const expected of [
      '.balloon-item:hover',
      '.glass-card-interactive:hover',
      '.bh-interactive:hover',
      '.hover-lift:hover',
      '.vancouver-card:hover',
      '.vancouver-btn-gradient:hover',
    ]) {
      expect(gated).toContain(expected);
    }
  });

  it('reveal do underline também responde a foco, fora do gate', () => {
    expect(css).toContain('.nav-link-holder:focus-within .link-block-underline');
    expect(css).toContain('.link-block:focus-visible .link-block-underline');
  });
});

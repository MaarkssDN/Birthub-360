import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

// id4354: ações destrutivas só no hover ficam invisíveis (mas tocáveis) em
// ponteiro coarse. Padrão CompanyList: visível por padrão, escondido até o
// hover só em pointer-fine, e visível com foco dentro do grupo (teclado).
const VISIBLE_ON_COARSE =
  'opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 group-focus-within:opacity-100';

describe('ações destrutivas visíveis em toque (id4354)', () => {
  it('excluir agente (AgentRegistry) não depende de hover', () => {
    const src = read('src/features/voice-hub/pages/Dashboard/AgentRegistry.tsx');
    expect(src).toContain(VISIBLE_ON_COARSE);
    expect(src).not.toContain('flex gap-1 opacity-0 group-hover:opacity-100');
  });

  it('excluir variável (BottomDrawer) não depende de hover e tem nome acessível', () => {
    const src = read('src/features/voice-hub/components/studio/panels/BottomDrawer.tsx');
    expect(src).toContain(VISIBLE_ON_COARSE);
    expect(src).toContain('aria-label={`Excluir variável ${k}`}');
    expect(src).not.toContain('opacity-0 group-hover:opacity-100');
  });
});

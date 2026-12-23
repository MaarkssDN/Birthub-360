import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('hover-only reveals ganham equivalente de foco (id3933 itens 1-4)', () => {
  it('CompanyList: ações da linha visíveis com focus-within', () => {
    const src = read('../companies/components/CompanyList.tsx');
    expect(src).toContain('pointer-fine:focus-within:opacity-100');
  });

  it('Sidebar voice-hub: favoritar/remover visíveis no foco e com aria-label', () => {
    const src = read('./components/Sidebar.tsx');
    expect(src.match(/group-focus-within\/item:opacity-100/g)).toHaveLength(3);
    expect(src.match(/focus:opacity-100/g)).toHaveLength(3);
    expect(src).toContain('aria-label={`Remover ${matched.label} dos favoritos`}');
    expect(src.match(/favoritos`}/g)).toHaveLength(3);
  });

  it('BottomDrawer: excluir variável visível no foco e nomeado', () => {
    const src = read('./components/studio/panels/BottomDrawer.tsx');
    expect(src).toContain('group-focus-within:opacity-100 focus:opacity-100');
    expect(src).toContain('aria-label={`Excluir variável ${k}`}');
  });

  it('AgentRegistry: excluir agente visível com focus-within', () => {
    const src = read('./pages/Dashboard/AgentRegistry.tsx');
    expect(src).toContain(
      'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100',
    );
  });
});

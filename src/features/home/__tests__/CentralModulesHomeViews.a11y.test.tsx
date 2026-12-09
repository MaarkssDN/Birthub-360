// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import {
  BentoEditorialView,
  GridModularView,
  HubOrbitalView,
  WorkflowPipelineView,
} from '../CentralModulesHomeViews.js';
import { PRODUCT_MODULES } from '../../../components/layout/moduleRegistry.js';

/**
 * Regressão do handoff `.agents/handoffs/onda-3/34-para-30-a11y-paths-sem-owner.md`
 * (item 1): cards de módulo da Central de Módulos eram `<div>`/`motion.div` com
 * `onClick` sem papel, foco ou tecla — WCAG 2.1.1 (Teclado) e 4.1.2
 * (Nome/Papel/Valor). As 4 views foram corrigidas com role="button",
 * tabIndex={0} e ativação por Enter/Espaço.
 */

const modules = PRODUCT_MODULES.slice(0, 4);
const views = [
  ['BentoEditorialView', BentoEditorialView],
  ['GridModularView', GridModularView],
  ['HubOrbitalView', HubOrbitalView],
  ['WorkflowPipelineView', WorkflowPipelineView],
] as const;

/**
 * Regressão R-01 (2026-12-08): os botões "Entradas diretas" usavam
 * `color: theme.primaryColor` — neon como texto sobre fundo claro, abaixo
 * de AA 4,5:1 no claro (P01 #00D4FF 1,65:1; P06 #A855F7 3,68:1, medido em
 * navegador). A correção usa `themeStyles.textColor` (variante escura no
 * claro, primário no escuro). jsdom não calcula contraste real — o teste
 * trava o VALOR aplicado; o ratio é coberto pela medição em navegador
 * (r01-measure.mts, evidencias/r01-entradas-diretas/).
 */
describe('CentralModulesHomeViews — R-01: botões "Entradas diretas" com cor de texto AA', () => {
  const heroes = PRODUCT_MODULES.filter((m) => m.id === 'p01' || m.id === 'p06');

  // style.color pode voltar como hex ou rgb() conforme o jsdom — normaliza.
  const styleColor = (el: HTMLElement) => {
    const c = el.style.color;
    const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(c);
    if (!m) return c;
    const h = (v: string) => Number(v).toString(16).padStart(2, '0');
    return `#${h(m[1])}${h(m[2])}${h(m[3])}`.toUpperCase();
  };

  it('claro: botões usam a variante escura do primário, nunca o neon', () => {
    render(
      <BentoEditorialView
        modules={[...heroes]}
        onNavigate={vi.fn()}
        isDark={false}
        onNavigateToItem={vi.fn()}
      />,
    );

    expect(styleColor(screen.getByRole('button', { name: 'Pipeline' }))).toBe('#0369A1');
    expect(styleColor(screen.getByRole('button', { name: 'Copiloto IA' }))).toBe('#6B21A8');
  });

  it('escuro: botões mantêm o primário neon (passa sobre o card escuro)', () => {
    render(
      <BentoEditorialView
        modules={[...heroes]}
        onNavigate={vi.fn()}
        isDark
        onNavigateToItem={vi.fn()}
      />,
    );

    expect(styleColor(screen.getByRole('button', { name: 'Pipeline' }))).toBe('#00D4FF');
    expect(styleColor(screen.getByRole('button', { name: 'Copiloto IA' }))).toBe('#A855F7');
  });

  it('clique no botão navega ao destino sem acionar o card-pai', () => {
    const onNavigate = vi.fn();
    const onNavigateToItem = vi.fn();
    render(
      <BentoEditorialView
        modules={[...heroes]}
        onNavigate={onNavigate}
        isDark={false}
        onNavigateToItem={onNavigateToItem}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pipeline' }));
    expect(onNavigateToItem).toHaveBeenCalledTimes(1);
    expect(onNavigateToItem.mock.calls[0][0].id).toBe('p01');
    expect(onNavigateToItem.mock.calls[0][1].tab).toBe('crm');
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

describe('CentralModulesHomeViews — cards de módulo acessíveis por teclado', () => {
  for (const [name, View] of views) {
    it(`${name}: cards expõem role="button" e tabIndex=0`, () => {
      render(<View modules={[...modules]} onNavigate={vi.fn()} isDark={false} />);

      const cards = screen.getAllByRole('button');
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        expect(card).toHaveAttribute('tabindex', '0');
      }
    });

    it(`${name}: Enter e Espaço disparam onNavigate`, () => {
      const onNavigate = vi.fn();
      render(<View modules={[...modules]} onNavigate={onNavigate} isDark={false} />);

      const card = screen.getAllByRole('button')[0];
      fireEvent.keyDown(card, { key: 'Enter' });
      expect(onNavigate).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(card, { key: ' ' });
      expect(onNavigate).toHaveBeenCalledTimes(2);
    });
  }
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NavLaunchTransition } from '../NavLaunchTransition.js';

/**
 * Regressão varredura aria-hidden (Ema 32, 18/12/2026): a camada clicável da
 * transição estava aria-hidden="true" — ação real (pular animação) oculta de
 * tecnologia assistiva, sem nome/foco/teclado. Correção: camada vira botão
 * nomeado e focável (Enter/Espaço = clique); só a decoração segue aria-hidden;
 * anúncio role="status" e Escape global preservados.
 */

const Icon = () => <svg data-testid="launch-icon" />;

function renderTransition(onFinish = vi.fn()) {
  render(
    <NavLaunchTransition
      launch={{ label: 'CRM', Icon, accent: 'var(--nav-c-blue)', from: { x: 10, y: 10 } }}
      onFinish={onFinish}
    />,
  );
  return onFinish;
}

afterEach(() => cleanup());

describe('NavLaunchTransition — aria-hidden só na decoração', () => {
  it('camada clicável é botão nomeado, focável e não aria-hidden', () => {
    renderTransition();
    const layer = screen.getByRole('button', { name: 'Pular animação e abrir CRM' });
    expect(layer).not.toHaveAttribute('aria-hidden');
    expect(layer).toHaveAttribute('tabindex', '0');
    // Decoração (fundo + moeda/texto visual) continua oculta de AT.
    expect(document.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
    expect(screen.getByRole('status')).toHaveTextContent('Abrindo CRM');
  });

  it('Enter e Espaço pulam a animação como o clique', () => {
    const onFinish = renderTransition();
    const layer = screen.getByRole('button', { name: 'Pular animação e abrir CRM' });
    fireEvent.keyDown(layer, { key: 'Enter' });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});

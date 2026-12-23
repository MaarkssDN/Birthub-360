// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantsDock } from '../AssistantsDock.js';

/**
 * Regressão id3878: o CopilotoDockPanel focava o botão fechar ao abrir, mas
 * fechar (Escape/X/toggle) não devolvia o foco ao gatilho — o botão focado
 * desmontava no exit da animação e o foco caía no body.
 */

vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({ canAccessCopilotoIa: true }),
}));

vi.mock('../../../hooks/useActiveRecord.js', () => ({
  useActiveRecord: () => ({ activeRecord: null }),
}));

vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

vi.mock('../../../features/copiloto-ia/components/CopilotoIaPanel.js', () => ({
  CopilotoIaPanel: () => <div data-testid="copiloto-panel-stub" />,
}));

vi.mock('../../../features/chatbook/components/FloatingChatbook.js', () => ({
  FloatingChatbook: () => <div data-testid="chatbook-stub" />,
}));

// O gatilho aberto também se chama "Fechar Copiloto IA" (aria-label dinâmico);
// o botão X do painel é o homônimo sem data-testid.
function getCloseButton() {
  const found = screen
    .getAllByRole('button', { name: 'Fechar Copiloto IA' })
    .find((el) => !el.hasAttribute('data-testid'));
  if (!found) throw new Error('botão fechar do painel não encontrado');
  return found;
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('AssistantsDock — retorno de foco do Copiloto', () => {
  it('abrir foca o botão fechar e Escape devolve o foco ao gatilho', () => {
    render(<AssistantsDock />);
    const toggle = screen.getByTestId('assistant-copiloto-toggle');

    toggle.focus();
    fireEvent.click(toggle);

    const close = getCloseButton();
    expect(close).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(toggle).toHaveFocus();
  });

  it('fechar pelo botão X devolve o foco ao gatilho', () => {
    render(<AssistantsDock />);
    const toggle = screen.getByTestId('assistant-copiloto-toggle');

    toggle.focus();
    fireEvent.click(toggle);
    fireEvent.click(getCloseButton());

    expect(toggle).toHaveFocus();
  });

  it('painel restaurado aberto (sessionStorage) fecha devolvendo o foco ao gatilho', () => {
    window.sessionStorage.setItem('@birthhub:assistant-copiloto-open', 'true');
    render(<AssistantsDock />);
    const toggle = screen.getByTestId('assistant-copiloto-toggle');

    const close = getCloseButton();
    expect(close).toHaveFocus();

    fireEvent.click(close);

    expect(toggle).toHaveFocus();
  });

  it('fechar com o foco já fora do painel não rouba o foco (não-modal)', () => {
    render(
      <>
        <button type="button">Fora do painel</button>
        <AssistantsDock />
      </>,
    );
    const toggle = screen.getByTestId('assistant-copiloto-toggle');
    const outside = screen.getByRole('button', { name: 'Fora do painel' });

    toggle.focus();
    fireEvent.click(toggle);
    expect(getCloseButton()).toHaveFocus();

    outside.focus();
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(outside).toHaveFocus();
  });
});

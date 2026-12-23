// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingTour } from './OnboardingTour.js';

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => {
      const { initial, animate, exit, transition, layout, ...rest } = props;
      void initial;
      void animate;
      void exit;
      void transition;
      void layout;
      return <div {...rest}>{children}</div>;
    },
  },
  useReducedMotion: () => true,
}));

vi.mock('../../../components/ui/BrandOrb.js', () => ({
  BrandOrb: () => <div data-testid="brand-orb" />,
}));

vi.mock('../../../contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'dark' }),
}));

vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { playClick: vi.fn() },
}));

describe('OnboardingTour — B2-06 foco ao trocar de passo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('restaura o foco no cartão do passo e anuncia a mensagem com aria-live', () => {
    render(<OnboardingTour />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    const cardPasso1 = screen.getByRole('dialog', { name: /passo 1 de 4/ });
    expect(cardPasso1).toHaveFocus();
    expect(screen.getByText(/Bem-vindo à nossa plataforma/)).toHaveAttribute('aria-live', 'polite');

    const avancar = screen.getByRole('button', { name: /Avançar/ });
    avancar.focus();
    expect(avancar).toHaveFocus();
    fireEvent.click(avancar);

    // O cartão remonta (key={currentStep}); sem a correção o foco caía no body.
    const cardPasso2 = screen.getByRole('dialog', { name: /passo 2 de 4/ });
    expect(cardPasso2).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });
});

describe('OnboardingTour — B2-08 Escape com guarda de campo editável', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('primeiro Esc em INPUT/TEXTAREA/SELECT/contentEditable não fecha; Esc fora de campo fecha', () => {
    render(
      <>
        <OnboardingTour />
        <input aria-label="campo texto" />
        <textarea aria-label="campo longo" />
        <select aria-label="campo select">
          <option value="a">A</option>
        </select>
        {/* biome-ignore lint/a11y/useSemanticElements: fixture simula editor rich-text contentEditable, objeto do B2-08 */}
        <div
          role="textbox"
          aria-label="editor rico"
          tabIndex={0}
          contentEditable
          suppressContentEditableWarning
        >
          <span>texto editável</span>
        </div>
      </>,
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByRole('dialog', { name: /passo 1 de 4/ })).toBeInTheDocument();

    for (const campo of [
      screen.getByLabelText('campo texto'),
      screen.getByLabelText('campo longo'),
      screen.getByLabelText('campo select'),
      screen.getByText('texto editável'),
    ]) {
      campo.focus();
      fireEvent.keyDown(campo, { key: 'Escape' });
      // O Esc pertence ao campo; o tour continua aberto.
      expect(screen.getByRole('dialog', { name: /passo 1 de 4/ })).toBeInTheDocument();
      expect(window.localStorage.getItem('@prospector:has_seen_tour')).toBeNull();
    }

    // Fora de campo editável, o Esc fecha o tour e marca como visto.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /passo 1 de 4/ })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('@prospector:has_seen_tour')).toBe('true');
  });
});

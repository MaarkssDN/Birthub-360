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

// Reconciliação pilha app-shell × tour: o gate do AppLayout já lia
// has_seen_tour via safeStorage, mas o próprio tour lia/escrevia
// localStorage cru — storage bloqueado lançava no efeito e no fechar.
describe('OnboardingTour — storage bloqueado não derruba o tour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('getItem lançando: tour aparece mesmo assim, sem exceção', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    render(<OnboardingTour />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText(/Bem-vindo à nossa plataforma/)).toBeInTheDocument();
  });

  it('setItem lançando ao fechar: fecha sem exceção', () => {
    render(<OnboardingTour />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText(/Bem-vindo à nossa plataforma/)).toBeInTheDocument();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    fireEvent.click(screen.getByRole('button', { name: /Pular Tour/ }));
    expect(screen.queryByText(/Bem-vindo à nossa plataforma/)).not.toBeInTheDocument();
  });
});

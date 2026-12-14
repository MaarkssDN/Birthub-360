import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Sem animação de saída: o que se prova é o timer, não o framer.
vi.mock('framer-motion', async () => {
  const React = await import('react');
  const strip = ({
    layout,
    initial,
    animate,
    exit,
    transition,
    drag,
    dragConstraints,
    dragElastic,
    onDragEnd,
    ...rest
  }: any) => React.createElement('div', rest);
  return {
    AnimatePresence: ({ children }: any) => React.createElement(React.Fragment, null, children),
    motion: { div: strip },
    useReducedMotion: () => true,
  };
});

import { toast } from '../../../lib/toast.js';
import { Toaster } from '../Toaster.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// WCAG 2.2.1/2.2.2: auto-dismiss do toast pausa com ponteiro/foco dentro
// dele e retoma ao sair — ninguém perde a mensagem por ler devagar.
describe('tempo-limite — toast pausa em hover/foco (WCAG 2.2.1/2.2.2)', () => {
  it('hover segura o toast além dos 4,5s; sair retoma e dispensa', () => {
    vi.useFakeTimers();
    render(<Toaster />);
    act(() => {
      toast.error('Erro sintético');
    });
    const alerta = screen.getByRole('alert');
    fireEvent.mouseEnter(alerta);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.mouseLeave(alerta);
    act(() => {
      vi.advanceTimersByTime(4_600);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('foco no botão fechar segura o toast; blur retoma', () => {
    vi.useFakeTimers();
    render(<Toaster />);
    act(() => {
      toast.success('Salvo sintético');
    });
    const fechar = screen.getByRole('button', { name: 'Fechar notificação' });
    fireEvent.focus(fechar);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('status')).toBeTruthy();
    fireEvent.blur(fechar);
    act(() => {
      vi.advanceTimersByTime(4_600);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

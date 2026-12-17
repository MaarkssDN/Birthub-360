import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useFocusTrap } from '../useFocusTrap.js';

function Dialog({ onEscape }: { onEscape?: () => void }) {
  const ref = useFocusTrap<HTMLDivElement>(true, onEscape);
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Teste">
      <button type="button">Primeiro</button>
      <button type="button">Último</button>
    </div>
  );
}

describe('useFocusTrap', () => {
  it('foca o primeiro elemento ao abrir', () => {
    render(<Dialog />);
    expect(document.activeElement).toBe(screen.getByText('Primeiro'));
  });

  it('Tab no último volta para o primeiro; Shift+Tab no primeiro vai ao último', () => {
    render(<Dialog />);
    const first = screen.getByText('Primeiro');
    const last = screen.getByText('Último');
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('Escape chama onEscape', () => {
    const onEscape = vi.fn();
    render(<Dialog onEscape={onEscape} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

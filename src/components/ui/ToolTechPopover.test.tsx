import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TechToolInfo } from './TechToolLogo.js';
import { ToolTechPopover } from './ToolTechPopover.js';

const info: TechToolInfo = {
  name: 'React',
  category: 'Frontend',
  color: '#61DAFB',
  bgColor: '#0B2530',
  borderColor: '#1F4F64',
  description: 'Biblioteca de interface.',
};

const dialogButtons = () =>
  Array.from(screen.getByRole('dialog').querySelectorAll('button'));

describe('ToolTechPopover — focus trap e backdrop (id3875)', () => {
  it('backdrop não é focável nem interativo aninhado; clique fora fecha, dentro não', () => {
    const onClose = vi.fn();
    render(<ToolTechPopover info={info} onClose={onClose} onFilterByTool={vi.fn()} />);

    const backdrop = screen.getByTestId('tool-tech-popover-backdrop');
    expect(backdrop.tagName).toBe('DIV');
    expect(backdrop.getAttribute('tabindex')).toBeNull();
    // Nenhum botão envolve o painel (interativo aninhado).
    expect(backdrop.closest('button')).toBeNull();

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Tab circula dentro do painel e recaptura foco de fora', () => {
    render(
      <>
        <button type="button">Atrás do modal</button>
        <ToolTechPopover info={info} onClose={vi.fn()} onFilterByTool={vi.fn()} />
      </>,
    );
    const buttons = dialogButtons();
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    // Foco inicial no botão fechar (X).
    expect(document.activeElement).toBe(first);

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Foco escapou para trás do modal: Tab recaptura para o primeiro focável.
    screen.getByRole('button', { name: 'Atrás do modal' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });

  it('Escape fecha e o foco retorna ao controle que abriu', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">Abrir</button>
        <ToolTechPopover info={null} onClose={onClose} />
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Abrir' });
    trigger.focus();

    rerender(
      <>
        <button type="button">Abrir</button>
        <ToolTechPopover info={info} onClose={onClose} />
      </>,
    );
    expect(document.activeElement).toBe(dialogButtons()[0]);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <>
        <button type="button">Abrir</button>
        <ToolTechPopover info={null} onClose={onClose} />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Abrir' }));
  });
});

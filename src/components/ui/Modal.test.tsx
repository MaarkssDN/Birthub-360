import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal.js';

describe('Modal foco/id', () => {
  it('dois modais têm aria-labelledby únicos apontando ao próprio título', () => {
    render(
      <>
        <Modal isOpen onClose={vi.fn()} title="Primeiro"><button type="button">A</button></Modal>
        <Modal isOpen onClose={vi.fn()} title="Segundo"><button type="button">B</button></Modal>
      </>,
    );
    const dialogs = screen.getAllByRole('dialog');
    const ids = dialogs.map((d) => d.getAttribute('aria-labelledby'));
    expect(new Set(ids).size).toBe(2);
    expect(document.getElementById(ids[0]!)?.textContent).toBe('Primeiro');
    expect(document.getElementById(ids[1]!)?.textContent).toBe('Segundo');
  });

  it('Tab ignora focáveis ocultos/aria-hidden e recaptura foco fora', () => {
    render(
      <>
        <button type="button">Fora</button>
        <Modal isOpen onClose={vi.fn()} title="Teste">
          <span aria-hidden="true"><button type="button">Oculto aria</button></span>
          <button type="button" style={{ display: 'none' }}>Oculto css</button>
          <button type="button">Visível</button>
        </Modal>
      </>,
    );
    const outside = screen.getByText('Fora');
    outside.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    // primeiro focável visível é o botão fechar do cabeçalho
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Fechar diálogo');
    const visible = screen.getByText('Visível');
    visible.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Fechar diálogo');
  });
});

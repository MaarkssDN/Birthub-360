import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from '../Dialog.js';
import { Drawer } from '../Drawer.js';

// jsdom não implementa PointerEvent (button some e o Radix não defere o
// fechamento p/ o click). Polyfill mínimo baseado em MouseEvent.
class PointerEventPolyfill extends MouseEvent {
  pointerId = 1;
  pointerType = 'mouse';
  isPrimary = true;
}
window.PointerEvent = PointerEventPolyfill as typeof PointerEvent;

// Radix registra o listener de pointerdown fora via setTimeout(0).
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

// WCAG 2.5.2: pressionar fora não fecha no pointerdown; clique completo
// fora fecha; arrastar p/ dentro e soltar cancela (o click no ancestral
// comum não pode fechar).
describe('PonteiroCancelar (WCAG 2.5.2)', () => {
  it('Dialog: pointerdown fora não fecha; clique completo fora fecha', async () => {
    const onClose = vi.fn();
    render(
      <Dialog isOpen onClose={onClose} title="Título">
        corpo
      </Dialog>,
    );
    await flush();
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerUp(document.body, { button: 0 });
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Dialog: arrastar p/ dentro e soltar cancela o fechamento', async () => {
    const onClose = vi.fn();
    render(
      <Dialog isOpen onClose={onClose} title="Título">
        corpo
      </Dialog>,
    );
    await flush();
    fireEvent.pointerDown(document.body, { button: 0 });
    fireEvent.pointerUp(screen.getByRole('dialog', { name: 'Título' }), { button: 0 });
    // Click dispara no ancestral comum (body) mesmo soltando dentro.
    fireEvent.click(document.body);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Drawer: soltar dentro cancela; clique completo fora fecha', async () => {
    const onClose = vi.fn();
    render(
      <Drawer isOpen onClose={onClose} title="Painel">
        corpo
      </Drawer>,
    );
    await flush();
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerUp(screen.getByRole('dialog', { name: 'Painel' }), { button: 0 });
    fireEvent.click(document.body);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body, { button: 0 });
    fireEvent.pointerUp(document.body, { button: 0 });
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

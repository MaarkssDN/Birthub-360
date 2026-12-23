import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Dialog } from './Dialog.js';
import { Drawer } from './Drawer.js';

afterEach(() => {
  cleanup();
});

function DialogHarness() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Abrir diálogo
      </button>
      <Dialog isOpen={isOpen} onClose={() => setIsOpen(false)} title="Diálogo">
        <p>Conteúdo do diálogo</p>
      </Dialog>
    </>
  );
}

function DrawerHarness() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Abrir gaveta
      </button>
      <Drawer isOpen={isOpen} onClose={() => setIsOpen(false)} title="Gaveta">
        <p>Conteúdo da gaveta</p>
      </Drawer>
    </>
  );
}

function MountedOpenDialogHarness() {
  const [isMounted, setIsMounted] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setIsMounted(true)}>
        Abrir confirmação
      </button>
      {isMounted ? (
        <Dialog isOpen onClose={() => setIsMounted(false)} title="Confirmação">
          <p>Confirmar ação?</p>
        </Dialog>
      ) : null}
    </>
  );
}

describe('retorno de foco no modo conveniência', () => {
  it('Dialog devolve o foco ao elemento que o abriu', async () => {
    render(<DialogHarness />);
    const opener = screen.getByRole('button', { name: 'Abrir diálogo' });
    opener.focus();

    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar modal' }));

    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('Drawer devolve o foco ao elemento que o abriu', async () => {
    render(<DrawerHarness />);
    const opener = screen.getByRole('button', { name: 'Abrir gaveta' });
    opener.focus();

    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar gaveta' }));

    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('Dialog montado já aberto captura e devolve o foco', async () => {
    render(<MountedOpenDialogHarness />);
    const opener = screen.getByRole('button', { name: 'Abrir confirmação' });
    opener.focus();

    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar modal' }));

    await waitFor(() => expect(opener).toHaveFocus());
  });
});

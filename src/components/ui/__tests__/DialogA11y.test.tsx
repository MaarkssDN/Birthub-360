import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConfirmDialog } from '../ConfirmDialog.js';
import { Dialog } from '../Dialog.js';

function ConfirmHarness() {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      <button
        type="button"
        onClick={() => void confirm({ title: 'Excluir?', description: 'Sem volta.' })}
      >
        abrir
      </button>
      {dialog}
    </>
  );
}

describe('Dialog a11y', () => {
  it('conveniência expõe role=dialog aria-modal com título', () => {
    render(
      <Dialog isOpen onClose={() => {}} title="Título">
        corpo
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Título' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });

  it('confirm é alertdialog descrito e foca Cancelar', async () => {
    render(<ConfirmHarness />);
    screen.getByRole('button', { name: 'abrir' }).click();
    const alert = await screen.findByRole('alertdialog', { name: 'Excluir?' });
    const describedBy = alert.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)?.textContent).toContain('Sem volta.');
    expect(document.activeElement?.textContent).toContain('Cancelar');
  });
});

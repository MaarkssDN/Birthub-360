import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toast } from '../../../lib/toast.js';
import { Alert } from '../Alert.js';
import { CopyButton } from '../CopyButton.js';
import { Toaster } from '../Toaster.js';

describe('AlertasLive', () => {
  it('Alert: erro/aviso interrompem (alert), sucesso/info só anunciam (status)', () => {
    render(
      <>
        <Alert severity="error">Falha sintética</Alert>
        <Alert severity="warning">Aviso sintético</Alert>
        <Alert severity="success">Sucesso sintético</Alert>
        <Alert severity="info">Info sintética</Alert>
      </>,
    );
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(screen.getAllByRole('status')).toHaveLength(2);
    const sucesso = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('Sucesso sintético'));
    expect(sucesso).toBeTruthy();
  });

  it('Toaster: contêiner existe vazio antes do toast; sucesso=status, erro=alert', async () => {
    const { container } = render(<Toaster />);
    // Live region precisa preexistir à inserção do conteúdo.
    expect(container.firstElementChild).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    act(() => {
      toast.success('Salvo sintético');
    });
    expect(await screen.findByRole('status')).toBeTruthy();
    act(() => {
      toast.error('Erro sintético');
    });
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('CopyButton anuncia copiado em live region persistente', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(<CopyButton value="texto sintético" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    await waitFor(() => expect(status.textContent).toContain('Copiado!'));
    expect(writeText).toHaveBeenCalledWith('texto sintético');
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from '../../../lib/toast.js';
import { Alert } from '../Alert.js';
import { Toaster } from '../Toaster.js';

afterEach(() => {
  vi.useRealTimers();
});

function AlertHarness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button">Antes</button>
      {open && (
        <Alert severity="info" onClose={() => setOpen(false)}>
          Aviso sintético
        </Alert>
      )}
      <button type="button">Depois</button>
    </>
  );
}

describe('FocoFechar', () => {
  it('Alert: fechar com foco no botão move p/ o próximo focável, não p/ o body', () => {
    render(<AlertHarness />);
    const fechar = screen.getByRole('button', { name: 'Fechar alerta' });
    fechar.focus();
    fireEvent.click(fechar);
    expect(screen.queryByText('Aviso sintético')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois' }));
  });

  it('Toaster: fechar com foco no botão move p/ o próximo focável fora do toast', async () => {
    render(
      <>
        <Toaster />
        <button type="button">Depois do toast</button>
      </>,
    );
    act(() => {
      toast.success('Salvo sintético');
    });
    const fechar = await screen.findByRole('button', { name: 'Fechar notificação' });
    fechar.focus();
    fireEvent.click(fechar);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois do toast' }));
  });

  it('Toaster: timeout sem foco dentro não rouba; com foco dentro restaura', () => {
    vi.useFakeTimers();
    render(
      <>
        <button type="button">Campo do usuário</button>
        <Toaster />
        <button type="button">Depois do toast</button>
      </>,
    );
    const campo = screen.getByRole('button', { name: 'Campo do usuário' });
    campo.focus();
    act(() => {
      toast.info('Primeiro sintético');
    });
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    // Timeout com o usuário em outro lugar: foco intacto.
    expect(document.activeElement).toBe(campo);

    act(() => {
      toast.info('Segundo sintético');
    });
    // O primeiro toast ainda está na animação de saída: pega o último.
    const fechares = screen.getAllByRole('button', { name: 'Fechar notificação' });
    fechares[fechares.length - 1].focus();
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    // Timeout com foco no toast: vai ao próximo focável, não ao body.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois do toast' }));
  });
});

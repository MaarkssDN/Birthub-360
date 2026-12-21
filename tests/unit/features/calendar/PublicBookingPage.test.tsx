import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicBookingPage } from '../../../../src/features/calendar/components/PublicBookingPage';

const apiGet = vi.fn();
const apiPost = vi.fn();

vi.mock('../../../../src/lib/api.js', () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
    post: (...args: unknown[]) => apiPost(...args),
  },
}));

function bookingData(availableSlots: string[]) {
  return {
    id: 'link-1',
    slug: 'joao-vendas',
    title: 'Reunião com João',
    description: null,
    durationMin: 30,
    date: '2026-12-14',
    timeZone: 'America/Sao_Paulo',
    bufferMin: 15,
    host: { name: 'João Vendedor', role: 'CLOSER', organization: 'Birth Hub 360' },
    availableSlots,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/book/joao-vendas']}>
      <Routes>
        <Route path="/book/:slug" element={<PublicBookingPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('PublicBookingPage — disponibilidade por data (Fatia 1 UI)', () => {
  it('consulta slots da data selecionada e mostra fuso/janelas', async () => {
    apiGet.mockResolvedValue(bookingData(['09:00', '10:00']));
    renderPage();

    expect(await screen.findByText('Reunião com João')).toBeTruthy();
    expect(apiGet.mock.calls[0][0]).toMatch(/^\/api\/calendar\/book\/joao-vendas\?date=\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByText(/America\/Sao_Paulo/)).toBeTruthy();
    expect(screen.getByLabelText(/Horário Disponível/)).toBeTruthy();
  });

  it('trocar a data refaz a consulta e dia sem slots desabilita o envio', async () => {
    apiGet
      .mockResolvedValueOnce(bookingData(['09:00']))
      .mockResolvedValueOnce(bookingData([]));
    renderPage();
    await screen.findByText('Reunião com João');

    fireEvent.change(screen.getByLabelText(/Data Desejada/), {
      target: { value: '2026-12-19' },
    });

    expect(await screen.findByText(/Sem horários disponíveis nesta data/)).toBeTruthy();
    expect(apiGet).toHaveBeenLastCalledWith('/api/calendar/book/joao-vendas?date=2026-12-19');
    expect((screen.getByRole('button', { name: /Confirmar Agendamento/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('erro no envio mantém o formulário e mostra o motivo', async () => {
    apiGet.mockResolvedValue(bookingData(['10:00']));
    apiPost.mockRejectedValue(new Error('Este horário acabou de ser reservado por outra pessoa.'));
    renderPage();
    await screen.findByText('Reunião com João');

    fireEvent.change(screen.getByLabelText(/Seu Nome Completo/), { target: { value: 'Cliente' } });
    fireEvent.change(screen.getByLabelText(/E-mail Corporativo/), {
      target: { value: 'cliente@empresa.com' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/), { target: { value: '11999998888' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Agendamento/ }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/acabou de ser reservado/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText(/Seu Nome Completo/)).toBeTruthy());
  });

  it('tela de sucesso permite cancelar com o token de gerenciamento', async () => {
    apiGet.mockResolvedValue(bookingData(['10:00']));
    apiPost
      .mockResolvedValueOnce({
        host: 'João Vendedor',
        title: 'Reunião com João',
        date: '2026-12-14',
        time: '10:00',
        meetUrl: null,
        timeZone: 'America/Sao_Paulo',
        reminderPlan: [],
        manageToken: { token: 'token-assinado', expiresAt: '2026-12-14T13:00:00Z' },
      })
      .mockResolvedValueOnce({ cancelled: true, bookingId: 'activity-1' });
    renderPage();
    await screen.findByText('Reunião com João');
    fireEvent.change(screen.getByLabelText(/Seu Nome Completo/), { target: { value: 'Cliente' } });
    fireEvent.change(screen.getByLabelText(/E-mail Corporativo/), {
      target: { value: 'cliente@empresa.com' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/), { target: { value: '11999998888' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Agendamento/ }));

    fireEvent.click(await screen.findByRole('button', { name: /Cancelar reunião/ }));

    expect(await screen.findByText('Reunião cancelada.')).toBeTruthy();
    expect(apiPost).toHaveBeenLastCalledWith('/api/calendar/book/joao-vendas/cancel', {
      token: 'token-assinado',
    });
  });
});

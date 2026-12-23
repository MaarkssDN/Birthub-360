import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
const apiPost = vi.fn();

vi.mock('@/lib/api.js', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args), post: (...args: unknown[]) => apiPost(...args) },
}));

import { PublicBookingPage } from '@/features/calendar/components/PublicBookingPage.js';

const data = {
  id: 'l1',
  slug: 'demo',
  title: 'Demonstração',
  durationMin: 30,
  host: { name: 'Consultor', role: 'Closer', organization: 'Birthub' },
  availableSlots: ['10:00'],
};

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
});

function renderPage() {
  return render(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/book/demo'] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, {
          path: '/book/:slug',
          element: React.createElement(PublicBookingPage),
        }),
      ),
    ),
  );
}

describe('PublicBookingPage — estados canônicos', () => {
  it('erro de carga vira alert com retry', async () => {
    apiGet.mockRejectedValueOnce(new Error('link inativo'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Agendamento Indisponível');
    apiGet.mockResolvedValueOnce(data);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Demonstração')).toBeInTheDocument();
  });

  it('erro de envio mantém o formulário (não derruba para indisponível)', async () => {
    apiGet.mockResolvedValueOnce(data);
    renderPage();
    const nome = await screen.findByLabelText(/Seu Nome Completo/i);
    fireEvent.change(nome, { target: { value: 'Maria' } });
    fireEvent.change(screen.getByLabelText(/E-mail Corporativo/i), {
      target: { value: 'maria@empresa.com' },
    });
    fireEvent.change(screen.getByLabelText(/WhatsApp/i), {
      target: { value: '11999998888' },
    });
    apiPost.mockRejectedValueOnce(new Error('horário ocupado'));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Agendamento/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('horário ocupado');
    expect(screen.getByLabelText(/Seu Nome Completo/i)).toHaveValue('Maria');
    expect(screen.queryByText('Agendamento Indisponível')).not.toBeInTheDocument();
  });
});

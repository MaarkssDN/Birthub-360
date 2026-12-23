import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const range = vi.fn();

vi.mock('@/features/calendar/calendar.api.js', () => ({
  activitySubject: () => 'Assunto',
  calendarApi: { range: (...args: unknown[]) => range(...args), update: vi.fn() },
}));
vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { name: 'Marcelo', role: 'ADMIN' } }),
}));
vi.mock('@/features/calendar/components/BookingLinksModal.js', () => ({
  BookingLinksModal: () => null,
}));

import { Calendar } from '@/features/calendar/components/Calendar.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  range.mockReset();
});

describe('Calendar — estados canônicos', () => {
  it('erro sem dados vira alert com retry para o mês vazio confirmado', async () => {
    range.mockRejectedValueOnce(new Error('api fora'));
    render(React.createElement(Calendar));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar o calendário');
    expect(screen.queryByText('Nenhuma atividade neste mês')).not.toBeInTheDocument();
    range.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Nenhuma atividade neste mês')).toBeInTheDocument();
    expect(screen.getByTestId('canonical-empty-state')).toHaveTextContent('Nenhuma atividade neste mês');
  });
});

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();

vi.mock('@/lib/api.js', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args), post: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));

import { BookingLinksModal } from '@/features/calendar/components/BookingLinksModal.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  apiGet.mockReset();
});

describe('BookingLinksModal — estados canônicos', () => {
  it('erro ao carregar vira alert com retry, nunca "nenhum link criado"', async () => {
    apiGet.mockRejectedValueOnce(new Error('api fora'));
    render(React.createElement(BookingLinksModal, { isOpen: true, onClose: () => {} }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Erro ao carregar links de agendamento',
    );
    expect(screen.queryByText(/Nenhum link de agendamento/)).not.toBeInTheDocument();
    apiGet.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByTestId('canonical-empty-state')).toHaveTextContent(
      'Nenhum link de agendamento criado ainda',
    );
  });
});

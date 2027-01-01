import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveSessionsPanel } from '../../../../src/features/settings/components/ActiveSessionsPanel.js';

// FIX-AUTH-19 (Nera 96): UI das sessões ativas sobre o contrato real de
// auth-extra.routes.ts — { success, sessions[] } sem token, `current` marca a
// sessão deste navegador, DELETE 409 na atual, revoke-others retorna `revoked`.

const fetchMock = vi.fn();

const current = {
  id: 'sess-atual',
  userAgent: 'Chrome Windows',
  ipAddress: '203.0.113.10',
  createdAt: '2026-12-17T10:00:00.000Z',
  expiresAt: '2026-12-24T10:00:00.000Z',
  current: true,
};
const other = {
  id: 'sess-outra',
  userAgent: 'Safari iPhone',
  ipAddress: '198.51.100.20',
  createdAt: '2026-12-16T10:00:00.000Z',
  expiresAt: '2026-12-23T10:00:00.000Z',
  current: false,
};

function jsonResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 409, json: async () => body };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ActiveSessionsPanel (FIX-AUTH-19)', () => {
  it('lista sessões, marca a atual sem botão de encerrar e não expõe token', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true, sessions: [current, other] }));
    render(<ActiveSessionsPanel />);

    expect(await screen.findByText(/Chrome Windows/)).toBeTruthy();
    expect(screen.getByText('Sessão atual')).toBeTruthy();
    expect(screen.getByText(/Safari iPhone/)).toBeTruthy();
    // Só a outra sessão tem botão individual; a atual não é revogável por engano.
    expect(screen.getAllByRole('button', { name: 'Encerrar sessão' })).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth-extra/sessions',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('encerra sessão individual e remove da lista com feedback', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: true, sessions: [current, other] }))
      .mockResolvedValueOnce(jsonResponse({ success: true }));
    render(<ActiveSessionsPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar sessão' }));

    expect(await screen.findByText('Sessão encerrada.')).toBeTruthy();
    expect(screen.queryByText(/Safari iPhone/)).toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth-extra/sessions/sess-outra',
      expect.objectContaining({ method: 'DELETE', credentials: 'include' }),
    );
  });

  it('revogar outras pede confirmação e mantém só a atual', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: true, sessions: [current, other] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, revoked: 1 }));
    render(<ActiveSessionsPanel />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Encerrar sessões em outros dispositivos' }),
    );
    // Nada foi chamado ainda: confirmação inline antes da ação destrutiva.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' }));

    expect(
      await screen.findByText('1 sessão em outro dispositivo foi encerrada.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Safari iPhone/)).toBeNull();
    expect(screen.getByText(/Chrome Windows/)).toBeTruthy();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth-extra/sessions/revoke-others',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('erro de carregamento mostra alerta e permite tentar de novo', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: false, error: 'Sessão expirada.' }, false))
      .mockResolvedValueOnce(jsonResponse({ success: true, sessions: [current] }));
    render(<ActiveSessionsPanel />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Sessão expirada.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.getByText(/Chrome Windows/)).toBeTruthy());
  });

  it('falha ao revogar mantém a sessão na lista e mostra o erro do backend', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: true, sessions: [current, other] }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: 'Sessão não encontrada.' }, false),
      );
    render(<ActiveSessionsPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar sessão' }));

    expect(await screen.findByText('Sessão não encontrada.')).toBeTruthy();
    expect(screen.getByText(/Safari iPhone/)).toBeTruthy();
  });

  // FIX-AUTH-42 (Nera 96): ramos do painel sem exercício — lista vazia,
  // cancelar a confirmação destrutiva e falha do revoke-others.
  it('lista vazia mostra estado vazio sem botão de revogar outras', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true, sessions: [] }));
    render(<ActiveSessionsPanel />);

    expect(await screen.findByText('Nenhuma sessão ativa encontrada.')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Encerrar sessões em outros dispositivos' }),
    ).toBeNull();
  });

  it('cancelar a confirmação não chama revoke-others e mantém as sessões', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true, sessions: [current, other] }));
    render(<ActiveSessionsPanel />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Encerrar sessões em outros dispositivos' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Safari iPhone/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Encerrar sessões em outros dispositivos' }),
    ).toBeTruthy();
  });

  it('falha no revoke-others mantém as outras sessões e mostra o erro', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: true, sessions: [current, other] }))
      .mockResolvedValueOnce(
        jsonResponse(
          { success: false, error: 'Não foi possível identificar a sessão atual.' },
          false,
        ),
      );
    render(<ActiveSessionsPanel />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Encerrar sessões em outros dispositivos' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' }));

    expect(
      await screen.findByText('Não foi possível identificar a sessão atual.'),
    ).toBeTruthy();
    expect(screen.getByText(/Safari iPhone/)).toBeTruthy();
    expect(screen.queryByText(/foi encerrada/)).toBeNull();
  });
});

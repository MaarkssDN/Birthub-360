/**
 * FIX-AUTH-36 (Nera 96, 19/12/2026): o `DailyClosingProvider` envolve todo o
 * app autenticado (`src/App.tsx`) e alimenta a guarda `ProtectedRoute`
 * (FIX-AUTH-35, que o mockava), mas não tinha unitário próprio. Se a checagem
 * repetisse a cada navegação, se uma falha de rede bloqueasse o app inteiro
 * em vez do fail-open documentado, ou se a pendência de um usuário vazasse
 * para o próximo login no mesmo dispositivo, nenhum teste reprovaria.
 *
 * Só `useAuth` e `commercialIntelligenceApi.getPendingDailyClosing`
 * mockados: fixa a decisão do provider (uma checagem por usuário, fail-open,
 * reset no logout, `markResolved` sem round-trip), não a sessão real, o
 * backend do fechamento diário nem HTTP real.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { DailyClosingProvider, useDailyClosingGate } from '../DailyClosingContext.js';

const authMock = vi.hoisted(() => ({ currentUser: null as { id: string } | null }));
const pendingMock = vi.hoisted(() => vi.fn());

vi.mock('../AuthContext.js', () => ({
  useAuth: () => ({ currentUser: authMock.currentUser }),
}));
vi.mock('../../features/commercial-intelligence/commercialIntelligence.api.js', () => ({
  commercialIntelligenceApi: { getPendingDailyClosing: pendingMock },
}));

function Probe() {
  const { pendingClosing, markResolved } = useDailyClosingGate();
  return (
    <div>
      <p>
        {pendingClosing === undefined
          ? 'indefinido'
          : pendingClosing.pending
            ? 'pendente'
            : 'livre'}
      </p>
      {pendingClosing?.referenceDate ? <p>{pendingClosing.referenceDate}</p> : null}
      <button type="button" onClick={markResolved}>
        resolver
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <DailyClosingProvider>
      <Probe />
    </DailyClosingProvider>,
  );
}

afterEach(() => {
  cleanup();
  authMock.currentUser = null;
  pendingMock.mockReset();
});

describe('DailyClosingProvider', () => {
  it('sem usuário não checa e mantém a pendência indefinida', () => {
    renderProvider();
    expect(screen.getByText('indefinido')).toBeInTheDocument();
    expect(pendingMock).not.toHaveBeenCalled();
  });

  it('segura indefinido em voo e expõe a pendência com a data de referência', async () => {
    authMock.currentUser = { id: 'user-1' };
    let resolve!: (v: { pending: boolean; referenceDate: string }) => void;
    pendingMock.mockReturnValue(new Promise((r) => (resolve = r)));
    renderProvider();
    expect(screen.getByText('indefinido')).toBeInTheDocument();
    await act(async () => resolve({ pending: true, referenceDate: '2026-12-18' }));
    expect(screen.getByText('pendente')).toBeInTheDocument();
    expect(screen.getByText('2026-12-18')).toBeInTheDocument();
    expect(pendingMock).toHaveBeenCalledTimes(1);
  });

  it('checa uma única vez por usuário, mesmo com nova identidade do objeto de sessão', async () => {
    authMock.currentUser = { id: 'user-1' };
    pendingMock.mockResolvedValue({ pending: false });
    const { rerender } = renderProvider();
    expect(await screen.findByText('livre')).toBeInTheDocument();
    authMock.currentUser = { id: 'user-1' };
    rerender(
      <DailyClosingProvider>
        <Probe />
      </DailyClosingProvider>,
    );
    expect(screen.getByText('livre')).toBeInTheDocument();
    expect(pendingMock).toHaveBeenCalledTimes(1);
  });

  it('resposta nula do backend vale como sem pendência', async () => {
    authMock.currentUser = { id: 'user-1' };
    pendingMock.mockResolvedValue(null);
    renderProvider();
    expect(await screen.findByText('livre')).toBeInTheDocument();
  });

  it('falha da checagem é fail-open: libera em vez de bloquear o app', async () => {
    authMock.currentUser = { id: 'user-1' };
    pendingMock.mockRejectedValue(new Error('rede fora'));
    renderProvider();
    expect(await screen.findByText('livre')).toBeInTheDocument();
  });

  it('markResolved encerra a pendência sem novo round-trip', async () => {
    authMock.currentUser = { id: 'user-1' };
    pendingMock.mockResolvedValue({ pending: true, referenceDate: '2026-12-18' });
    renderProvider();
    expect(await screen.findByText('pendente')).toBeInTheDocument();
    fireEvent.click(screen.getByText('resolver'));
    expect(screen.getByText('livre')).toBeInTheDocument();
    expect(pendingMock).toHaveBeenCalledTimes(1);
  });

  it('logout reseta a pendência e o próximo login checa de novo', async () => {
    authMock.currentUser = { id: 'user-1' };
    pendingMock.mockResolvedValue({ pending: true, referenceDate: '2026-12-18' });
    const { rerender } = renderProvider();
    expect(await screen.findByText('pendente')).toBeInTheDocument();

    authMock.currentUser = null;
    rerender(
      <DailyClosingProvider>
        <Probe />
      </DailyClosingProvider>,
    );
    expect(screen.getByText('indefinido')).toBeInTheDocument();

    authMock.currentUser = { id: 'user-2' };
    pendingMock.mockResolvedValue({ pending: false });
    rerender(
      <DailyClosingProvider>
        <Probe />
      </DailyClosingProvider>,
    );
    expect(await screen.findByText('livre')).toBeInTheDocument();
    expect(pendingMock).toHaveBeenCalledTimes(2);
  });
});

/**
 * FIX-AUTH-35 (Nera 96, 19/12/2026): `ProtectedRoute` é a guarda viva de
 * todas as rotas autenticadas do `App.tsx` e não tinha unitário próprio.
 * Se o carregamento da sessão liberasse o conteúdo, se quem não está
 * logado não fosse mandado ao `/login` (com a rota de origem no state),
 * se o conteúdo piscasse antes da checagem do fechamento diário ou se o
 * fechamento pendente deixasse de bloquear, nenhum teste reprovaria.
 *
 * `useAuth`/`useDailyClosingGate` e o `DailyClosingGate` (lazy) mockados:
 * fixa a decisão da guarda (pending × sem usuário × fechamento
 * indefinido/pendente/resolvido), não a sessão real, o Better Auth, o
 * cookie nem o backend. FIX-AUTH-38 (19/12/2026) exercita o ramo de
 * senha temporária (`mustChangePassword`): gate de troca bloqueia o
 * conteúdo e tem precedência sobre a checagem do fechamento diário.
 * A correção do `mustChangePassword` auto-limpável vive em pilha
 * separada aguardando G4/NYX — não reexecutada aqui.
 * Ressalva de governança: `tests/` é do Agente 08 e
 * `src/components/layout/**` do Agente 31 (Noa); arquivo criado por
 * critério expresso desta frente, para ciência/G4.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const useAuthMock = vi.hoisted(() => vi.fn());
const useDailyClosingGateMock = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => useAuthMock() }));
vi.mock('@/contexts/DailyClosingContext', () => ({
  useDailyClosingGate: () => useDailyClosingGateMock(),
}));
vi.mock('@/features/commercial-intelligence/components/DailyClosingGate.js', () => ({
  DailyClosingGate: ({ onClosed }: { onClosed: () => void }) => (
    <button type="button" onClick={onClosed}>
      Fechamento diário pendente
    </button>
  ),
}));
vi.mock('@/features/auth/components/ChangePasswordGate.js', () => ({
  ChangePasswordGate: () => <p>Troca de senha</p>,
}));

import { ProtectedRoute } from '@/components/layout/ProtectedRoute';

afterEach(() => {
  cleanup();
  useAuthMock.mockReset();
  useDailyClosingGateMock.mockReset();
});

function LocationProbe() {
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  return (
    <p>
      rota:{location.pathname}
      {from ? ` de:${from}` : ''}
    </p>
  );
}

function renderGuard(path = '/app/crm') {
  // A guarda vive dentro de Routes como no App.tsx: fora delas, o
  // Navigate para /login a manteria montada e redirecionando em loop.
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/login" element={<p>Tela de login</p>} />
        <Route
          path="*"
          element={
            <ProtectedRoute>
              <p>Conteúdo protegido</p>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const LOGGED_USER = { id: 'u1', mustChangePassword: false };

describe('ProtectedRoute', () => {
  it('não renderiza nem redireciona enquanto a sessão carrega', () => {
    useAuthMock.mockReturnValue({ currentUser: null, isPending: true });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: undefined,
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    expect(screen.getByText('rota:/app/crm')).toBeInTheDocument();
  });

  it('manda quem não está logado ao /login guardando a rota de origem', () => {
    useAuthMock.mockReturnValue({ currentUser: null, isPending: false });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: { pending: false },
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    expect(screen.getByText('rota:/login de:/app/crm')).toBeInTheDocument();
  });

  it('segura o conteúdo enquanto o fechamento diário não foi checado', () => {
    useAuthMock.mockReturnValue({ currentUser: LOGGED_USER, isPending: false });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: undefined,
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    expect(screen.getByText('rota:/app/crm')).toBeInTheDocument();
  });

  it('bloqueia com o fechamento pendente e liga o onClosed ao markResolved', async () => {
    const markResolved = vi.fn();
    useAuthMock.mockReturnValue({ currentUser: LOGGED_USER, isPending: false });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: { pending: true },
      markResolved,
    });
    renderGuard();
    const gate = await screen.findByText('Fechamento diário pendente');
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    fireEvent.click(gate);
    expect(markResolved).toHaveBeenCalledTimes(1);
  });

  it('bloqueia com senha temporária e mostra o gate de troca', async () => {
    useAuthMock.mockReturnValue({
      currentUser: { id: 'u1', mustChangePassword: true },
      isPending: false,
    });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: { pending: false },
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(await screen.findByText('Troca de senha')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    expect(screen.getByText('rota:/app/crm')).toBeInTheDocument();
  });

  it('senha temporária tem precedência sobre o fechamento diário', async () => {
    useAuthMock.mockReturnValue({
      currentUser: { id: 'u1', mustChangePassword: true },
      isPending: false,
    });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: undefined,
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(await screen.findByText('Troca de senha')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo protegido')).not.toBeInTheDocument();
    expect(screen.queryByText('Fechamento diário pendente')).not.toBeInTheDocument();
  });

  it('libera o conteúdo para usuário logado sem fechamento pendente', () => {
    useAuthMock.mockReturnValue({ currentUser: LOGGED_USER, isPending: false });
    useDailyClosingGateMock.mockReturnValue({
      pendingClosing: { pending: false },
      markResolved: vi.fn(),
    });
    renderGuard();
    expect(screen.getByText('Conteúdo protegido')).toBeInTheDocument();
    expect(screen.getByText('rota:/app/crm')).toBeInTheDocument();
  });
});

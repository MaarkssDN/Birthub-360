/**
 * FIX-AUTH-39 (Nera 96, 19/12/2026): o `ChangePasswordGate` bloqueia o
 * app até a troca da senha temporária e não tinha unitário próprio — só
 * era mockado na guarda (FIX-AUTH-38). Se a validação local (mínimo 8,
 * confirmação) caísse, se a troca deixasse de revogar as outras sessões
 * (SEC-006) ou se o `mustChangePassword` não fosse limpo após o sucesso,
 * nenhum teste reprovaria.
 *
 * `authClient`/`fetch` mockados: fixa a decisão do componente, não o
 * Better Auth real, o cookie nem o backend. Ressalva de governança:
 * `tests/` é do Agente 08; arquivo criado por critério expresso desta
 * frente, para ciência/G4.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const changePasswordMock = vi.hoisted(() => vi.fn());
const updateUserMock = vi.hoisted(() => vi.fn());
const getSessionMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-client', () => ({
  authClient: {
    changePassword: (...a: unknown[]) => changePasswordMock(...a),
    updateUser: (...a: unknown[]) => updateUserMock(...a),
    getSession: (...a: unknown[]) => getSessionMock(...a),
  },
}));

import { ChangePasswordGate } from '@/features/auth/components/ChangePasswordGate';

const fetchMock = vi.fn(async () => ({ ok: true }));

beforeEach(() => {
  changePasswordMock.mockReset();
  updateUserMock.mockReset();
  getSessionMock.mockReset();
  getSessionMock.mockResolvedValue({ data: { user: { mustChangePassword: false } } });
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fill(current: string, next: string, confirm: string) {
  fireEvent.change(screen.getByLabelText(/Senha temporária/), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Confirme a nova senha'), {
    target: { value: confirm },
  });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: /Trocar senha e entrar/ }));
}

describe('ChangePasswordGate', () => {
  it('rejeita nova senha com menos de 8 caracteres sem chamar a API', async () => {
    render(<ChangePasswordGate />);
    fill('temporaria', 'curta', 'curta');
    submit();
    expect(
      await screen.findByText('A nova senha precisa ter pelo menos 8 caracteres.'),
    ).toBeInTheDocument();
    expect(changePasswordMock).not.toHaveBeenCalled();
  });

  it('rejeita confirmação divergente sem chamar a API', async () => {
    render(<ChangePasswordGate />);
    fill('temporaria', 'nova-senha-1', 'nova-senha-2');
    submit();
    expect(await screen.findByText('As senhas não coincidem.')).toBeInTheDocument();
    expect(changePasswordMock).not.toHaveBeenCalled();
  });

  it('mostra o erro da troca e não limpa o mustChangePassword', async () => {
    changePasswordMock.mockResolvedValue({ error: { message: 'Senha atual incorreta.' } });
    render(<ChangePasswordGate />);
    fill('errada', 'nova-senha-1', 'nova-senha-1');
    submit();
    expect(await screen.findByText('Senha atual incorreta.')).toBeInTheDocument();
    expect(updateUserMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('troca revogando as outras sessões, invalida cookie cache e dispara o welcome-email', async () => {
    changePasswordMock.mockResolvedValue({ error: null });
  it('troca revogando as outras sessões, limpa o gate e dispara o welcome-email', async () => {
    updateUserMock.mockResolvedValue({ error: null });
    const originalLocation = window.location;
    // jsdom não navega: captura o destino sem sair da página de teste.
    Object.defineProperty(window, 'location', {
      value: { href: '' },
      writable: true,
      configurable: true,
    });
    try {
      render(<ChangePasswordGate />);
      fill('temporaria', 'nova-senha-1', 'nova-senha-1');
      submit();
      await waitFor(() => expect(window.location.href).toBe('/app'));
      expect(changePasswordMock).toHaveBeenCalledWith({
        currentPassword: 'temporaria',
        newPassword: 'nova-senha-1',
        revokeOtherSessions: true,
      });
      // Reconciliado com dh02 (DEM-20261211-005): flag é limpa pelo servidor, não por updateUser.
      expect(updateUserMock).not.toHaveBeenCalled();
      expect(getSessionMock).toHaveBeenCalledWith({ query: { disableCookieCache: true } });
      expect(updateUserMock).toHaveBeenCalledWith({ mustChangePassword: false });
      expect(fetchMock).toHaveBeenCalledWith('/api/auth-extra/welcome-email', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      Object.defineProperty(window, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      });
    }
  });

  it('prossegue mesmo se a invalidação opcional do cookie cache falhar', async () => {
    changePasswordMock.mockResolvedValue({ error: null });
    getSessionMock.mockRejectedValue(new Error('falhou'));
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: { href: '' },
      writable: true,
      configurable: true,
    });
    try {
      render(<ChangePasswordGate />);
      fill('temporaria', 'nova-senha-1', 'nova-senha-1');
      submit();
      await waitFor(() => expect(window.location.href).toBe('/app'));
      expect(updateUserMock).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledWith('/api/auth-extra/welcome-email', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      Object.defineProperty(window, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      });
    }
  it('avisa quando a senha trocou mas o gate não liberou', async () => {
    updateUserMock.mockResolvedValue({ error: { message: 'falhou' } });
    render(<ChangePasswordGate />);
    fill('temporaria', 'nova-senha-1', 'nova-senha-1');
    submit();
    expect(
      await screen.findByText(/Senha trocada, mas não consegui liberar o acesso/),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

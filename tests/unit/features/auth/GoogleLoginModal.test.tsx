/**
 * FIX-AUTH-40 (Nera 96, 19/12/2026): o `GoogleLoginModal` é a porta de
 * entrada do login social e não tinha unitário próprio. Se o provedor ou
 * o `callbackURL` mudassem, se a carteira escolhida deixasse de ser
 * persistida antes do redirect, ou se uma falha ao iniciar o login
 * travasse o modal no estado de carregamento, nenhum teste reprovaria.
 *
 * `authClient`/`clientLogger` mockados: fixa a decisão do componente,
 * não o Better Auth real, o provedor Google nem o redirect. Ressalva de
 * governança: `tests/` é do Agente 08; arquivo criado por critério
 * expresso desta frente, para ciência/G4.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const socialMock = vi.hoisted(() => vi.fn());
const loggerErrorMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signIn: { social: (...a: unknown[]) => socialMock(...a) },
  },
}));
vi.mock('@/lib/clientLogger', () => ({
  clientLogger: { error: (...a: unknown[]) => loggerErrorMock(...a) },
}));

import { GoogleLoginModal } from '@/features/auth/components/GoogleLoginModal';

beforeEach(() => {
  socialMock.mockReset();
  loggerErrorMock.mockReset();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('GoogleLoginModal', () => {
  it('fechado não renderiza nada', () => {
    render(<GoogleLoginModal isOpen={false} onClose={vi.fn()} selectedBrand={null} />);
    expect(screen.queryByText('Fazer login')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continuar com o Google/ })).not.toBeInTheDocument();
  });

  it('persiste a carteira escolhida e inicia o login Google para /app', async () => {
    socialMock.mockResolvedValue({ data: {}, error: null });
    render(<GoogleLoginModal isOpen onClose={vi.fn()} selectedBrand="geral" />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar com o Google/ }));
    await waitFor(() =>
      expect(socialMock).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/app' }),
    );
    expect(localStorage.getItem('selectedBrand')).toBe('geral');
    // Redirect em curso: o modal fica no estado de carregamento, sem
    // oferecer um segundo clique.
    expect(await screen.findByText('Autenticando de forma segura...')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continuar com o Google/ })).not.toBeInTheDocument();
  });

  it('sem carteira escolhida não grava selectedBrand', async () => {
    socialMock.mockResolvedValue({ data: {}, error: null });
    render(<GoogleLoginModal isOpen onClose={vi.fn()} selectedBrand={null} />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar com o Google/ }));
    await waitFor(() => expect(socialMock).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem('selectedBrand')).toBeNull();
  });

  it('falha ao iniciar volta ao botão e registra o erro, sem travar', async () => {
    const falha = new Error('rede');
    socialMock.mockRejectedValue(falha);
    render(<GoogleLoginModal isOpen onClose={vi.fn()} selectedBrand={null} />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar com o Google/ }));
    expect(
      await screen.findByRole('button', { name: /Continuar com o Google/ }),
    ).toBeInTheDocument();
    expect(loggerErrorMock).toHaveBeenCalledWith(
      { err: falha },
      'Falha ao iniciar login com Google',
    );
  });

  it('botão fechar chama onClose sem iniciar login', () => {
    const onClose = vi.fn();
    render(<GoogleLoginModal isOpen onClose={onClose} selectedBrand={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(socialMock).not.toHaveBeenCalled();
  });
});

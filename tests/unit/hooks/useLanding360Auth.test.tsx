/**
 * FIX-AUTH-37 (Nera 96, 19/12/2026): `useLanding360Auth` é o hook vivo da
 * rota `/login` (signin/signup/forgot + SSO corporativo) e não tinha
 * unitário próprio. Se a validação local deixasse passar e-mail inválido
 * ou senha curta no cadastro, se o login com erro navegasse para dentro
 * do app, se o reset fosse pedido para outro destino ou se o SSO chamasse
 * o provedor social sem o discover aprovar, nenhum teste reprovaria.
 *
 * Só `authClient`/`SoundFX`/`fetch` mockados: fixa a decisão do hook, não
 * o Better Auth real, cookie, backend nem o provedor OAuth.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useLanding360Auth } from '@/features/landing/pages/landing360/useLanding360Auth';

const signInEmailMock = vi.hoisted(() => vi.fn());
const signUpEmailMock = vi.hoisted(() => vi.fn());
const requestPasswordResetMock = vi.hoisted(() => vi.fn());
const signInSocialMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signIn: { email: signInEmailMock, social: signInSocialMock },
    signUp: { email: signUpEmailMock },
    requestPasswordReset: requestPasswordResetMock,
  },
}));

vi.mock('@/lib/soundEffects', () => ({
  SoundFX: { play: vi.fn() },
}));

const navigateMock = vi.fn();

function renderAuth(search = '') {
  return renderHook(() =>
    useLanding360Auth({
      navigate: navigateMock as never,
      postLoginTarget: '/app',
      searchParams: new URLSearchParams(search),
    }),
  );
}

function fakeEvent() {
  return { preventDefault: vi.fn() } as never;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('useLanding360Auth', () => {
  it('validação local barra e-mail inválido e senha vazia sem chamar o authClient', async () => {
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('sem-arroba');
      result.current.setPassword('senha-valida');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toContain('e-mail corporativo válido');
    expect(signInEmailMock).not.toHaveBeenCalled();

    act(() => {
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('   ');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toContain('informe sua senha');
    expect(signInEmailMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('cadastro com senha curta é barrado localmente (mínimo 8)', async () => {
    const { result } = renderAuth();
    act(() => {
      result.current.setAuthMode('signup');
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('curta');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toContain('pelo menos 8 caracteres');
    expect(signUpEmailMock).not.toHaveBeenCalled();
  });

  it('login válido chama signIn.email com rememberMe/callback e navega com replace', async () => {
    signInEmailMock.mockResolvedValue({ data: {}, error: null });
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('  ana@empresa.com.br ');
      result.current.setPassword('senha-valida');
      result.current.setRememberMe(false);
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(signInEmailMock).toHaveBeenCalledWith(
      {
        email: 'ana@empresa.com.br',
        password: 'senha-valida',
        rememberMe: false,
        callbackURL: '/app',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(navigateMock).toHaveBeenCalledWith('/app', { replace: true });
    expect(result.current.errorMessage).toBe('');
  });

  it('login com erro expõe a mensagem, não navega e encerra o submitting', async () => {
    signInEmailMock.mockResolvedValue({
      data: null,
      error: { message: 'Credenciais inválidas.' },
    });
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('senha-errada');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toBe('Credenciais inválidas.');
    expect(result.current.isSubmitting).toBe(false);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('cadastro válido usa nome informado (ou prefixo do e-mail) e confirma por mensagem', async () => {
    signUpEmailMock.mockResolvedValue({ data: {}, error: null });
    const { result } = renderAuth();
    act(() => {
      result.current.setAuthMode('signup');
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('senha-valida');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(signUpEmailMock).toHaveBeenCalledWith(
      {
        email: 'ana@empresa.com.br',
        password: 'senha-valida',
        name: 'ana',
        callbackURL: '/app',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result.current.successMessage).toContain('Verifique seu e-mail');
    expect(result.current.isSubmitting).toBe(false);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('esqueci a senha pede reset para /reset-password sem exigir senha', async () => {
    requestPasswordResetMock.mockResolvedValue({ data: {}, error: null });
    const { result } = renderAuth();
    act(() => {
      result.current.setAuthMode('forgot');
      result.current.setEmail('ana@empresa.com.br');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(requestPasswordResetMock).toHaveBeenCalledWith(
      {
        email: 'ana@empresa.com.br',
        redirectTo: '/reset-password',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result.current.successMessage).toContain('Link de redefinição');
    expect(signInEmailMock).not.toHaveBeenCalled();
  });

  it('SSO só chama o provedor social depois do discover aprovar, com o provedor dele', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        provider: 'microsoft',
        providerName: 'Microsoft Entra ID',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    signInSocialMock.mockResolvedValue({ data: {}, error: null });
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('empresa.onmicrosoft.com');
    });
    await act(async () => {
      await result.current.handleSsoSubmit();
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/sso-discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: 'empresa.onmicrosoft.com' }),
      signal: expect.any(AbortSignal),
    });
    expect(signInSocialMock).toHaveBeenCalledWith(
      {
        provider: 'microsoft',
        callbackURL: '/app',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('SSO recusado no discover expõe o erro e não chama o provedor social', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ success: false, error: 'Provedor não configurado.' }),
      }),
    );
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('empresa.com.br');
    });
    await act(async () => {
      await result.current.handleSsoSubmit();
    });
    expect(result.current.errorMessage).toBe('Provedor não configurado.');
    expect(result.current.isSubmitting).toBe(false);
    expect(signInSocialMock).not.toHaveBeenCalled();
  });

  // FIX-AUTH-48: ramos de erro/falha de rede — sem estes casos, trocar o
  // fallback de erro sem `message`, mostrar sucesso num cadastro/reset
  // recusado ou travar o submitting numa exceção passaria despercebido.
  it('cadastro recusado sem message usa o fallback e não confirma sucesso', async () => {
    signUpEmailMock.mockResolvedValue({ data: null, error: {} });
    const { result } = renderAuth();
    act(() => {
      result.current.setAuthMode('signup');
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('senha-valida');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toBe(
      'Erro ao solicitar provisionamento. Verifique os dados.',
    );
    expect(result.current.successMessage).toBe('');
    expect(result.current.isSubmitting).toBe(false);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('reset recusado sem message usa o fallback e não confirma envio', async () => {
    requestPasswordResetMock.mockResolvedValue({ data: null, error: {} });
    const { result } = renderAuth();
    act(() => {
      result.current.setAuthMode('forgot');
      result.current.setEmail('ana@empresa.com.br');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toBe('Não foi possível enviar o link de redefinição.');
    expect(result.current.successMessage).toBe('');
    expect(result.current.isSubmitting).toBe(false);
  });

  it('exceção do signIn cai no catch: mensagem exposta, sem navegar nem travar', async () => {
    signInEmailMock.mockRejectedValue(new Error('Failed to fetch'));
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('senha-valida');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(result.current.errorMessage).toBe('Failed to fetch');
    expect(result.current.isSubmitting).toBe(false);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('SSO sem domínio é barrado localmente sem chamar o discover', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('   ');
    });
    await act(async () => {
      await result.current.handleSsoSubmit();
    });
    expect(result.current.errorMessage).toContain('informe o domínio corporativo');
    expect(result.current.isSubmitting).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(signInSocialMock).not.toHaveBeenCalled();
  });

  it('falha de rede no discover SSO avisa e não chama o provedor social', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('NetworkError')));
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('empresa.com.br');
    });
    await act(async () => {
      await result.current.handleSsoSubmit();
    });
    expect(result.current.errorMessage).toBe('NetworkError');
    expect(result.current.isSubmitting).toBe(false);
    expect(signInSocialMock).not.toHaveBeenCalled();
  });

  it('erro de retorno OAuth na query vira mensagem amigável, sem eco do código', () => {
    const { result } = renderAuth('?error=oauth_failed');
    expect(result.current.errorMessage).toContain('Falha na autenticação via SSO');
    expect(result.current.errorMessage).not.toContain('oauth_failed');
  });

  it('social: triplo clique chama o provedor uma vez, com signal', async () => {
    signInSocialMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderAuth();
    act(() => {
      void result.current.handleSocialSubmit('google');
      void result.current.handleSocialSubmit('google');
      void result.current.handleSocialSubmit('microsoft');
    });
    expect(signInSocialMock).toHaveBeenCalledTimes(1);
    expect(signInSocialMock).toHaveBeenCalledWith(
      { provider: 'google', callbackURL: '/app' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('social: erro do provedor vira mensagem e libera o submitting', async () => {
    signInSocialMock.mockResolvedValue({ error: { message: 'provedor recusou' } });
    const { result } = renderAuth();
    await act(async () => {
      await result.current.handleSocialSubmit('microsoft');
    });
    expect(result.current.errorMessage).toBe('provedor recusou');
    expect(result.current.isSubmitting).toBe(false);
  });

  it('timeout 15s aborta a tentativa e destrava com erro', async () => {
    vi.useFakeTimers();
    signInEmailMock.mockImplementation(
      (_data: unknown, opts: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    );
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail('ana@empresa.com.br');
      result.current.setPassword('senha-valida');
    });
    let pending: Promise<void>;
    act(() => {
      pending = result.current.handleAuthSubmit(fakeEvent());
    });
    await act(async () => {
      vi.advanceTimersByTime(15000);
      await pending!;
    });
    expect(result.current.errorMessage).toContain('Tempo de resposta excedido');
    expect(result.current.isSubmitting).toBe(false);
    vi.useRealTimers();
  });

  it('teto de tamanho barra entrada gigante sem chamar rede', async () => {
    const { result } = renderAuth();
    act(() => {
      result.current.setEmail(`${'a'.repeat(250)}@empresa.com.br`);
      result.current.setPassword('senha-valida');
    });
    await act(async () => {
      await result.current.handleAuthSubmit(fakeEvent());
    });
    expect(signInEmailMock).not.toHaveBeenCalled();
    expect(result.current.errorMessage).toContain('excede o tamanho máximo');
  });
});

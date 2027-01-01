import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { isAuthorizedLoginEmail } from '@/config/access-policy';
import { authClient } from '@/lib/auth-client';
import { SoundFX } from '@/lib/soundEffects';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
export function useLanding360Auth({
  navigate,
  postLoginTarget,
  searchParams,
}: {
  navigate: NavigateFunction;
  postLoginTarget: string;
  searchParams: URLSearchParams;
}) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [authMethod, setAuthMethod] = useState<'email' | 'sso'>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const AUTH_TIMEOUT_MS = 15000;
  // Timeout com cancelamento real: o AbortSignal vai no fetchOptions do
  // better-auth (better-fetch), entao a tentativa antiga e abortada, nao
  // apenas ignorada por um Promise.race sobre chamada ja iniciada.
  const withAuthTimeout = <T>(start: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
    return start(controller.signal)
      .catch((err: any) => {
        if (controller.signal.aborted) {
          throw new Error('Tempo de resposta excedido. Verifique sua conexão e tente novamente.');
        }
        throw err;
      })
      .finally(() => clearTimeout(timer));
  };
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Capturar erros passados por query string (ex: retorno de OAuth /login?error=...)
  useEffect(() => {
    const errorParam = searchParams.get('error');
    if (errorParam) {
      if (errorParam === 'sso_failed' || errorParam === 'oauth_failed') {
        setErrorMessage(
          'Falha na autenticação via SSO Empresarial. Tente novamente ou use E-mail Corporativo.',
        );
      } else if (errorParam === 'unauthorized') {
        setErrorMessage('Acesso não autorizado para esta organização.');
      } else {
        setErrorMessage(decodeURIComponent(errorParam));
      }
    }
  }, [searchParams]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorMessage('');
    setSuccessMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Por favor, informe seu e-mail corporativo.');
      return;
    }

    if (!isAuthorizedLoginEmail(trimmedEmail)) {
      setErrorMessage(
        'Por favor, informe um endereço de e-mail corporativo válido (ex: nome@empresa.com.br).',
      );
      return;
    }

    if (trimmedEmail.length > 254 || name.trim().length > 120 || password.length > 128) {
      setErrorMessage('Um dos campos excede o tamanho máximo permitido.');
      return;
    }

    if (authMode !== 'forgot' && password.trim().length === 0) {
      setErrorMessage('Por favor, informe sua senha de acesso.');
      return;
    }

    if (authMode === 'signup' && password.length < 8) {
      setErrorMessage('A senha de acesso corporativo deve conter pelo menos 8 caracteres.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    SoundFX.play('confirm');

    try {
      if (authMode === 'signin') {
        const result = await withAuthTimeout((signal) =>
          authClient.signIn.email(
            {
              email: trimmedEmail,
              password,
              rememberMe,
              callbackURL: postLoginTarget,
            },
            { signal },
          ),
        );

        if (result.error) {
          setErrorMessage(result.error.message || 'Credenciais inválidas. Tente novamente.');
          return;
        }

        void navigate(postLoginTarget, { replace: true });
      } else if (authMode === 'signup') {
        const result = await withAuthTimeout((signal) =>
          authClient.signUp.email(
            {
              email: trimmedEmail,
              password,
              name: name.trim() || email.split('@')[0],
              callbackURL: postLoginTarget,
            },
            { signal },
          ),
        );

        if (result.error) {
          setErrorMessage(
            result.error.message || 'Erro ao solicitar provisionamento. Verifique os dados.',
          );
          return;
        }

        setSuccessMessage(
          'Solicitação de provisionamento enviada com sucesso! Verifique seu e-mail corporativo.',
        );
      } else if (authMode === 'forgot') {
        const result = await withAuthTimeout((signal) =>
          authClient.requestPasswordReset(
            {
              email: trimmedEmail,
              redirectTo: '/reset-password',
            },
            { signal },
          ),
        );

        if (result.error) {
          setErrorMessage(result.error.message || 'Não foi possível enviar o link de redefinição.');
          return;
        }

        setSuccessMessage('Link de redefinição de senha enviado para seu e-mail corporativo.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Ocorreu um erro inesperado ao processar.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSsoSubmit = async () => {
    if (submittingRef.current) return;
    SoundFX.play('confirm');
    setErrorMessage('');
    setSuccessMessage('');

    const targetDomain = email.trim();
    if (!targetDomain) {
      setErrorMessage(
        'Por favor, informe o domínio corporativo da sua organização (ex: empresa.com.br).',
      );
      return;
    }

    if (targetDomain.length > 254) {
      setErrorMessage('O domínio informado excede o tamanho máximo permitido.');
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/sso-discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: targetDomain }),
        signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setErrorMessage(
          data.error || 'Provedor SSO corporativo não configurado para este domínio.',
        );
        return;
      }

      setSuccessMessage(`Conectando ao provedor empresarial ${data.providerName}...`);
      await withAuthTimeout((signal) =>
        authClient.signIn.social(
          {
            provider: data.provider,
            callbackURL: postLoginTarget,
          },
          { signal },
        ),
      );
    } catch (err: any) {
      setErrorMessage(
        err?.name === 'TimeoutError'
          ? 'Tempo de resposta excedido. Verifique sua conexão e tente novamente.'
          : err.message || 'Falha ao contatar serviço de autenticação SSO.',
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSocialSubmit = async (provider: 'google' | 'microsoft') => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage('');
    SoundFX.play('confirm');
    try {
      const result = await withAuthTimeout((signal) =>
        authClient.signIn.social({ provider, callbackURL: postLoginTarget }, { signal }),
      );
      if (result?.error) {
        setErrorMessage(
          result.error.message || 'Falha ao conectar com o provedor. Tente novamente.',
        );
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Falha ao conectar com o provedor. Tente novamente.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, currentTab: 'email' | 'sso') => {
    const tabs = ['email', 'sso'] as const;
    let nextTab: (typeof tabs)[number] | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      nextTab = currentTab === 'email' ? 'sso' : 'email';
    } else if (e.key === 'Home') {
      nextTab = tabs[0];
    } else if (e.key === 'End') {
      nextTab = tabs[tabs.length - 1];
    }
    if (!nextTab) return;
    e.preventDefault();
    setAuthMethod(nextTab);
    // Roving tabindex: o foco acompanha a aba selecionada (padrao WAI-ARIA tabs).
    document.getElementById(`auth-tab-${nextTab}`)?.focus();
  };
  return {
    authMode,
    setAuthMode,
    authMethod,
    setAuthMethod,
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    rememberMe,
    setRememberMe,
    showPassword,
    setShowPassword,
    isSubmitting,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    handleAuthSubmit,
    handleSsoSubmit,
    handleSocialSubmit,
    handleTabKeyDown,
  };
}

export type UseLanding360AuthResult = ReturnType<typeof useLanding360Auth>;

import type React from 'react';
import { useEffect, useState } from 'react';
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
    if (isSubmitting) return;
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

    if (authMode !== 'forgot' && !password.trim()) {
      setErrorMessage('Por favor, informe sua senha de acesso.');
      return;
    }

    if (authMode === 'signup' && password.trim().length < 8) {
      setErrorMessage('A senha de acesso corporativo deve conter pelo menos 8 caracteres.');
      return;
    }

    setIsSubmitting(true);
    SoundFX.play('confirm');

    try {
      if (authMode === 'signin') {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password: password.trim(),
          rememberMe,
          callbackURL: postLoginTarget,
        });

        // Verdade de estado: sem `data` não há sessão comprovada — um
        // resultado ambíguo ({ data: null, error: null }) não navega.
        if (result.error || !result.data) {
          setErrorMessage(
            result.error?.message ||
              'Não foi possível confirmar o acesso. Tente novamente.',
          );
          setIsSubmitting(false);
          return;
        }

        // Reset antes de navegar: se a rota não desmontar o formulário,
        // ele não pode ficar travado em submitting para sempre.
        setIsSubmitting(false);
        void navigate(postLoginTarget, { replace: true });
      } else if (authMode === 'signup') {
        const result = await authClient.signUp.email({
          email: email.trim(),
          password: password.trim(),
          name: name.trim() || email.split('@')[0],
          callbackURL: postLoginTarget,
        });

        if (result.error || !result.data) {
          setErrorMessage(
            result.error?.message ||
              'Não foi possível confirmar a solicitação. Verifique os dados e tente novamente.',
          );
          setIsSubmitting(false);
          return;
        }

        setSuccessMessage(
          'Solicitação de provisionamento enviada com sucesso! Verifique seu e-mail corporativo.',
        );
        setIsSubmitting(false);
      } else if (authMode === 'forgot') {
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: '/reset-password',
        });

        if (result.error || !result.data) {
          setErrorMessage(
            result.error?.message || 'Não foi possível enviar o link de redefinição.',
          );
          setIsSubmitting(false);
          return;
        }

        setSuccessMessage('Link de redefinição de senha enviado para seu e-mail corporativo.');
        setIsSubmitting(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Ocorreu um erro inesperado ao processar.');
      setIsSubmitting(false);
    }
  };

  const handleSsoSubmit = async () => {
    if (isSubmitting) return;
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

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/sso-discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: targetDomain }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        provider?: unknown;
        providerName?: unknown;
      } | null;

      // Sucesso ambíguo não conecta: exige success + provider válido.
      if (!res.ok || data?.success !== true || typeof data.provider !== 'string' || !data.provider) {
        setErrorMessage(
          data?.error || 'Provedor SSO corporativo não configurado para este domínio.',
        );
        setIsSubmitting(false);
        return;
      }

      const providerName =
        typeof data.providerName === 'string' && data.providerName
          ? data.providerName
          : data.provider;
      setSuccessMessage(`Conectando ao provedor empresarial ${providerName}...`);
      const social = await authClient.signIn.social({
        provider: data.provider,
        callbackURL: postLoginTarget,
      });
      if (social?.error) {
        setSuccessMessage('');
        setErrorMessage(
          social.error.message || 'Falha ao iniciar autenticação SSO. Tente novamente.',
        );
        setIsSubmitting(false);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Falha ao contatar serviço de autenticação SSO.');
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
    handleTabKeyDown,
  };
}

export type UseLanding360AuthResult = ReturnType<typeof useLanding360Auth>;

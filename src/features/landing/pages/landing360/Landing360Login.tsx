import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';

import { Link } from 'react-router-dom';

import { SoundFX } from '@/lib/soundEffects';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** TELA 2: LOGIN — modal / tela de acesso corporativo (Impeccable split-stage). */

import { BH360LogoMark } from './landing360.data.js';
import { Landing360LoginDossier } from './Landing360LoginDossier.js';
import type { UseLanding360AuthResult } from './useLanding360Auth.js';
interface Landing360LoginProps {
  activeScreen: 'intro' | 'login';
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  isFullscreen: boolean;
  handleToggleFullscreen: () => void;
  handleBackToHome: () => void;
  postLoginTarget: string;
  auth: UseLanding360AuthResult;
}

export function Landing360Login({
  activeScreen,
  theme,
  toggleTheme,
  isFullscreen,
  handleToggleFullscreen,
  handleBackToHome,
  auth: {
    authMode,
    setAuthMode,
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
  },
}: Landing360LoginProps) {
  return (
    <div
      className={`fixed inset-0 w-full h-full flex flex-col items-center justify-start z-50 login-antessala-backdrop ${
        theme === 'dark' ? 'bg-[#060D19]' : 'bg-[#F4F6FA]'
      } px-4 py-4 sm:px-6 sm:py-8 lg:px-12 overflow-y-auto transition-all duration-500 ${
        activeScreen === 'login'
          ? 'opacity-100 pointer-events-auto'
          : 'hidden opacity-0 pointer-events-none'
      }`}
    >
      {/* Camada ambiente cinematográfica & mesh gradient com profundidade */}
      <div className="b360-ambient" aria-hidden="true">
        <div className="b360-orb b360-orb-a" />
        <div className="b360-orb b360-orb-b" />
        <div className="b360-orb b360-orb-c" />
        <div className="b360-orbit-ring" />
      </div>

      {/* Topo do Modal com navegação utilitária de alta precisão */}
      <div className="b360-login-rise b360-login-rise-1 w-full max-w-6xl flex items-center justify-between mb-4 sm:mb-8 z-10">
        <button
          id="btn-back"
          type="button"
          onClick={handleBackToHome}
          className="text-slate-700 dark:text-slate-300 hover:text-[#00D4FF] dark:hover:text-[#00D4FF] transition-all flex items-center gap-2 font-mono text-xs sm:text-sm font-bold uppercase tracking-wider cursor-pointer px-4 py-2 rounded-xl bg-white/80 dark:bg-[#0C1526]/80 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 shadow-sm hover:border-[#00D4FF]/40"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar ao Início</span>
        </button>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            className="landing-theme-toggle-btn px-3 py-2 rounded-xl bg-white/80 dark:bg-[#0C1526]/80 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 hover:border-[#00D4FF]/40 transition-all cursor-pointer"
            aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
            title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#F59E0B]" />
            ) : (
              <Moon className="w-4 h-4 text-[#00D4FF]" />
            )}
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Ativar modo tela cheia'}
            title={isFullscreen ? 'Sair da tela cheia' : 'Ativar modo tela cheia'}
            className="text-slate-600 dark:text-slate-400 hover:text-[#00D4FF] transition-all font-mono text-xs cursor-pointer flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/80 dark:bg-[#0C1526]/80 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 hover:border-[#00D4FF]/40"
          >
            <span>{isFullscreen ? 'Sair Tela Cheia' : 'Tela Cheia'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Grid Principal Split-Stage (Dossiê Executivo à Esquerda, Cockpit de Acesso à Direita) */}
      <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start my-auto z-10 pb-12">
        {/* ═══ COLUNA ESQUERDA: DOSSIÊ EXECUTIVO DE REVENUE INTELLIGENCE (5 COLS) ═══ */}
        <Landing360LoginDossier />

        {/* ═══ COLUNA DIREITA: COCKPIT DE AUTENTICAÇÃO ELEVADO (7 COLS) ═══ */}
        <div className="col-span-1 lg:col-span-7 flex flex-col items-center">
          {/* Card Central Glassmórfico Elevado */}
          <div className="b360-login-rise b360-login-rise-2 w-full max-w-[500px] rounded-3xl bg-white/95 dark:bg-[#0C1526]/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xl p-6 sm:p-8 relative transition-all">
            {/* Header do Cockpit */}
            <div className="flex flex-col items-center text-center mb-6">
              <div className="relative mb-3">
                <div className="absolute -inset-2 rounded-full bg-[#00D4FF]/20 blur-md pointer-events-none" />
                <BH360LogoMark size={46} />
              </div>

              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono font-bold uppercase tracking-wider bg-[#00D4FF]/10 border border-[#00D4FF]/30 text-[#0284C7] dark:text-[#00D4FF] mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] animate-pulse" />
                <span>Revenue Command Center · Antessala</span>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-1.5 leading-tight text-center">
                <span>
                  {authMode === 'signup'
                    ? 'Solicitar Acesso Corporativo'
                    : authMode === 'forgot'
                      ? 'Redefinir Senha'
                      : 'Acessar o Command Center'}
                </span>
              </h2>
              <p className="font-sans text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-[380px] mx-auto leading-relaxed text-center">
                {authMode === 'signup'
                  ? 'Preencha suas informações corporativas para provisionamento de acesso seguro.'
                  : authMode === 'forgot'
                    ? 'Informe seu e-mail corporativo para receber o link de redefinição imediato.'
                    : 'Acesse o console unificado de Revenue Intelligence e Gestão 360°.'}
              </p>

              {/* Pill de preenchimento rápido para demonstração executiva */}
              {authMode === 'signin' && (
                <button
                  type="button"
                  onClick={() => {
                    setEmail('executivo@empresa.com.br');
                    setPassword('SenhaForte123!');
                    setErrorMessage('');
                    SoundFX.play('click');
                  }}
                  className="mt-3.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-[#00D4FF] dark:hover:text-[#00D4FF] bg-slate-100 dark:bg-slate-800/60 hover:bg-[#00D4FF]/10 dark:hover:bg-[#00D4FF]/10 border border-slate-200 dark:border-slate-700/60 transition-all cursor-pointer"
                  title="Preencher com credenciais de demonstração homologadas"
                >
                  <span>⚡ Preencher demonstração</span>
                </button>
              )}
            </div>

            {/* Mensagens de Feedback com Alto Contraste & Acessibilidade */}
            {errorMessage && (
              <div
                id="auth-error-message"
                role="alert"
                className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-500/40 flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200 animate-fadeIn"
              >
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="font-medium font-sans">{errorMessage}</p>
              </div>
            )}

            {successMessage && (
              <div
                id="auth-status-message"
                role="status"
                className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-500/40 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 animate-fadeIn"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="font-medium font-sans">{successMessage}</p>
              </div>
            )}

            {/* Formulário de acesso por e-mail (SSO retirado: sem comprovação) */}
            <form onSubmit={handleAuthSubmit} className="space-y-4" noValidate>
                {authMode === 'signup' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-name"
                      className="block font-mono text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                    >
                      Nome Completo
                    </label>
                    <input
                      id="login-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full h-11 bg-slate-50 dark:bg-[#070D18] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700/80 focus:border-[#00D4FF] focus:ring-2 focus:ring-[#00D4FF]/20 rounded-xl px-4 text-sm font-sans outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      placeholder="Seu nome completo"
                      autoComplete="name"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-email"
                      className="block font-mono text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                    >
                      E-mail Corporativo
                    </label>
                    <span className="font-mono text-xs text-[#0284C7] dark:text-[#00D4FF]">
                      Domínio empresarial
                    </span>
                  </div>
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? 'auth-error-message' : undefined}
                    className="w-full h-11 bg-slate-50 dark:bg-[#070D18] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700/80 focus:border-[#00D4FF] focus:ring-2 focus:ring-[#00D4FF]/20 rounded-xl px-4 text-sm font-sans outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    placeholder="nome@empresa.com.br"
                    required
                    autoComplete="email"
                  />
                </div>

                {authMode !== 'forgot' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="login-password"
                        className="block font-mono text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                      >
                        Senha de Acesso
                      </label>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-invalid={Boolean(errorMessage)}
                        aria-describedby={errorMessage ? 'auth-error-message' : undefined}
                        className="w-full h-11 bg-slate-50 dark:bg-[#070D18] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700/80 focus:border-[#00D4FF] focus:ring-2 focus:ring-[#00D4FF]/20 rounded-xl px-4 text-sm font-sans outline-none transition-all pr-11 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        placeholder="••••••••"
                        required
                        autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowPassword(!showPassword);
                          SoundFX.play('click');
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-[#00D4FF] transition-colors p-1.5 cursor-pointer rounded-lg"
                        aria-label="Mostrar ou ocultar senha"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {/* Medidor de força de senha dinâmico para novo acesso */}
                    {password.length > 0 && (
                      <div className="pt-1.5 space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span className="text-slate-500 dark:text-slate-400">
                            Complexidade da Senha
                          </span>
                          <span
                            className={
                              password.length < 8
                                ? 'text-red-500 font-semibold'
                                : password.length < 10
                                  ? 'text-amber-500 font-semibold'
                                  : /[A-Z]/.test(password) &&
                                      /[0-9]/.test(password) &&
                                      /[^A-Za-z0-9]/.test(password)
                                    ? 'text-emerald-500 font-bold'
                                    : 'text-[#0284C7] dark:text-[#00D4FF] font-semibold'
                            }
                          >
                            {password.length < 8
                              ? 'Fraca'
                              : password.length < 10
                                ? 'Média'
                                : /[A-Z]/.test(password) &&
                                    /[0-9]/.test(password) &&
                                    /[^A-Za-z0-9]/.test(password)
                                  ? 'Excelente'
                                  : 'Forte'}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1 h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full transition-all duration-300 ${password.length > 0 ? (password.length < 8 ? 'bg-red-500' : 'bg-emerald-500') : 'bg-transparent'}`}
                          />
                          <div
                            className={`h-full transition-all duration-300 ${password.length >= 8 ? (password.length < 10 ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-transparent'}`}
                          />
                          <div
                            className={`h-full transition-all duration-300 ${password.length >= 10 ? 'bg-emerald-500' : 'bg-transparent'}`}
                          />
                          <div
                            className={`h-full transition-all duration-300 ${password.length >= 10 && /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password) ? 'bg-emerald-400' : 'bg-transparent'}`}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {authMode === 'signin' && (
                  <div className="flex items-center justify-between pt-1 font-sans text-xs">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#070D18] text-[#0284C7] dark:text-[#00D4FF] focus:ring-0 focus:ring-offset-0 cursor-pointer"
                      />
                      <span>Manter conectado</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('forgot');
                        setErrorMessage('');
                        setSuccessMessage('');
                        SoundFX.play('click');
                      }}
                      className="font-medium text-[#0284C7] dark:text-[#00D4FF] hover:underline cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                )}

                {/* Botão de Envio Primário Impeccable (Calibrado WCAG 2.2 AA - D4) */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 rounded-xl cursor-pointer shadow-lg transition-all duration-200 disabled:opacity-50 text-white dark:text-[#041c32] font-mono text-sm font-bold uppercase tracking-wider flex items-center justify-center gap-2.5 bg-gradient-to-r from-[#0369A1] via-[#0284C7] to-[#0369A1] dark:from-[#00D4FF] dark:via-[#38BDF8] dark:to-[#00D4FF] hover:brightness-105 shadow-[#00D4FF]/20 hover:shadow-[#00D4FF]/35 active:scale-[0.99]"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin text-white dark:text-[#041c32]" />
                  ) : (
                    <>
                      <span>
                        {authMode === 'signup'
                          ? 'Solicitar Acesso'
                          : authMode === 'forgot'
                            ? 'Enviar Link de Redefinição'
                            : 'Entrar na Plataforma'}
                      </span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                    </>
                  )}
                </button>
            </form>

            {/* Alternância de Modo (Criar / Entrar / Recuperar) */}
            <div className="mt-5 text-center">
              {authMode === 'signin' && (
                <button
                  type="button"
                  aria-label="Criar conta"
                  onClick={() => {
                    setAuthMode('signup');
                    setErrorMessage('');
                    setSuccessMessage('');
                    SoundFX.play('click');
                  }}
                  className="font-sans text-xs text-slate-600 dark:text-slate-400 hover:text-[#00D4FF] transition-colors cursor-pointer"
                >
                  Não possui credenciais corporativas?{' '}
                  <span className="font-bold text-[#0284C7] dark:text-[#00D4FF] hover:underline">
                    Criar conta
                  </span>
                </button>
              )}

              {authMode === 'signup' && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setErrorMessage('');
                    setSuccessMessage('');
                    SoundFX.play('click');
                  }}
                  className="font-sans text-xs text-slate-600 dark:text-slate-400 hover:text-[#00D4FF] transition-colors cursor-pointer"
                >
                  Já possui credenciais corporativas?{' '}
                  <span className="font-bold text-[#0284C7] dark:text-[#00D4FF] hover:underline">
                    Fazer login
                  </span>
                </button>
              )}

              {authMode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setErrorMessage('');
                    setSuccessMessage('');
                    SoundFX.play('click');
                  }}
                  className="font-sans text-xs text-slate-600 dark:text-slate-400 hover:text-[#00D4FF] transition-colors cursor-pointer"
                >
                  Voltar para{' '}
                  <span className="font-bold text-[#0284C7] dark:text-[#00D4FF] hover:underline">
                    Login Corporativo
                  </span>
                </button>
              )}
            </div>

            {/* Régua Técnica de Segurança e Conformidade (Arquitetura Real) */}
            <div className="mt-5 p-3 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-slate-800">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="flex flex-col items-center">
                  <span className="font-mono text-xs font-bold text-[#0284C7] dark:text-[#00D4FF]">
                    Multi-Tenant
                  </span>
                  <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Isolamento RLS
                  </span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="font-mono text-xs font-bold text-[#0284C7] dark:text-[#00D4FF]">
                    Sessão Segura
                  </span>
                  <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Cookie HttpOnly
                  </span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="font-mono text-xs font-bold text-[#92400E] dark:text-[#F59E0B]">
                    LGPD / Art. 18
                  </span>
                  <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Privacidade Total
                  </span>
                </div>
                <div className="flex flex-col items-center">
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Criptografia
                  </span>
                  <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    AES-256-GCM
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

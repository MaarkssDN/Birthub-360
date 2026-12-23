import { ArrowRight } from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authClient } from '../../../lib/auth-client.js';
import { BirthubLogo } from '../components/design-system/index.js';
import { getAccessibleTextOnBrand } from '../components/design-system/tokens.js';
import { useSessionStore } from '../store/useSessionStore.js';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const fetchSession = useSessionStore((state) => state.fetchSession);
  const emailId = useId();
  const passwordId = useId();
  // `--brand-color` is tenant-controlled (Organization branding) and applied to the DOM by
  // `App.tsx` regardless of auth state, so it is already readable on this pre-login page. A
  // hardcoded `text-white` on `bg-brand` fails WCAG contrast the moment a tenant picks a light
  // brand color — see `getAccessibleTextOnBrand`.
  const brandColor = useSessionStore((state) => state.brandColor);
  const accessibleBrandText = getAccessibleTextOnBrand(brandColor);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      // Autenticação canônica Better Auth (POST /api/auth/sign-in/email) — o endpoint legado
      // /api/auth/login com JWT próprio do voice-hub foi removido na adaptação ao schema
      // canônico (handoff 01-para-12-voicehub-adaptacao-modelos-canonicos).
      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
      });

      if (result.error) {
        throw new Error(result.error.message || 'Erro ao realizar login.');
      }

      // Populate the real session (id/email/role/organizationId) before navigating so the shell
      // renders the real user on the very first dashboard paint instead of a loading flash.
      await fetchSession();
      navigate('/dashboard');
    } catch (err: unknown) {
      setError((err instanceof Error && err.message) || 'Erro de conexão.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden">
        <div className="p-8">
          <div className="flex items-center gap-3 mb-8 justify-center">
            <div className="p-2 bg-white border border-slate-200 rounded-lg">
              <BirthubLogo className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">Birth Hub 360° · Voice Hub</h1>
          </div>

          <h2 className="text-xl font-semibold text-center mb-6 text-slate-700">Login</h2>

          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-50 text-red-600 text-sm rounded-lg text-center">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor={emailId} className="block text-sm font-medium text-slate-700 mb-1">
                Email
              </label>
              <input
                id={emailId}
                autoComplete="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-brand outline-none"
                required
              />
            </div>
            <div>
              <label htmlFor={passwordId} className="block text-sm font-medium text-slate-700 mb-1">
                Senha
              </label>
              <input
                id={passwordId}
                autoComplete="current-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-brand outline-none"
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-brand hover:opacity-90 font-bold py-3 rounded-lg transition-[transform,opacity,background-color,border-color,box-shadow,color] flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ color: accessibleBrandText }}
            >
              {loading ? (
                'Entrando...'
              ) : (
                <>
                  Entrar <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-slate-500">
            Não tem uma conta?{' '}
            <Link to="/register" className="text-brand hover:underline">
              Registre-se
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

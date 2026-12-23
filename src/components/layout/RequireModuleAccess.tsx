import { Loader2, ShieldAlert, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { type ModuleKey, moduleLabel } from '../../config/module-catalog.js';
import { useModuleAccess } from '../../hooks/useModuleAccess.js';

interface RequireModuleAccessProps {
  moduleKey: ModuleKey;
  children: ReactNode;
}

/**
 * Guarda de autorização por concessão individual de módulo (substitui RequireUserAllowed +
 * EXECUTIVE_HUB_ALLOWED_EMAIL). A lista real de módulos concedidos ao usuário logado vem de
 * `GET /api/module-access/me` (useModuleAccess) — nunca do e-mail nem de um papel fixo. A
 * concessão é gerenciada por um ADMIN no painel (`ModuleAccessAdmin.tsx`, `/app/module-access`).
 * Bloqueia acesso direto por URL, não só o item de navegação — mesma razão de RequireRole.
 */
export function RequireModuleAccess({ moduleKey, children }: RequireModuleAccessProps) {
  const { grantedModules, isLoading, error, retry } = useModuleAccess();

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Carregando acesso ao módulo"
        className="flex-1 flex items-center justify-center p-8"
        aria-label="Verificando acesso ao módulo"
      >
        <Loader2 className="w-6 h-6 animate-spin text-ink-2" aria-hidden="true" />
      </div>
    );
  }

  if (grantedModules.includes(moduleKey)) return <>{children}</>;

  // Erro ao verificar concessão ≠ sem concessão: estado próprio com retry,
  // fail-closed (children não renderiza) sem mandar pedir liberação ao admin.
  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-8">
        <div className="max-w-md text-center space-y-3" role="alert">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
            <WifiOff className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-ink">Não foi possível verificar seu acesso</h2>
          <p className="text-sm text-ink-2">
            A verificação de acesso ao módulo &quot;{moduleLabel(moduleKey)}&quot; falhou. Verifique
            sua conexão e tente novamente.
          </p>
          <button
            type="button"
            onClick={retry}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-soft"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-8">
      <div className="max-w-md text-center space-y-3">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
          <ShieldAlert className="w-7 h-7" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-bold text-ink">Acesso Restrito</h2>
        <p className="text-sm text-ink-2">
          Você não tem acesso ao módulo &quot;{moduleLabel(moduleKey)}&quot;. Peça a um
          administrador da sua organização para liberar este acesso no painel de administração.
        </p>
      </div>
    </div>
  );
}

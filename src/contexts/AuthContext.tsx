/* eslint-disable react-refresh/only-export-components */
import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react';
import {
  canAccessCommercialIntelligence,
  canAccessCopilotoIa,
  hasRequiredRole,
  isKnownRole,
  type Role,
} from '../lib/auth/authorization.js';
import { authClient } from '../lib/auth-client.js';
import { offlineScopeGuard } from '../features/mobile/offlineScopeGuard.js';

export interface UserSession {
  id: string;
  name: string;
  email: string;
  role: string;
  roleTitle: string;
  permissions: string[];
  avatarBg: string;
  mustChangePassword: boolean;
  organizationId?: string | null;
  /** Avatar do usuário (User.image no schema) — já gravado no backend, opcional. Consumidores
   *  devem sempre ter um fallback (iniciais) para quando for null/undefined. */
  image?: string | null;
}

interface AuthContextType {
  currentUser: UserSession | null;
  isAdmin: boolean;
  logout: () => void;
  canAccessAdminPanel: () => boolean;
  /** Comercial Inteligente (Revenue Command Center executivo) — ADMIN/GESTOR, ver src/lib/auth/authorization.ts. */
  canAccessCommercialIntelligence: boolean;
  /** Copiloto Comercial IA — ADMIN/GESTOR/CLOSER/SDR, ver COPILOTO_IA_ROLES em src/lib/auth/authorization.ts. */
  canAccessCopilotoIa: boolean;
  isPending: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Papéis reais gravados em User.role (ver src/lib/auth/authorization.ts, fonte canônica de RBAC).
// Este arquivo já usou um segundo taxonomia de papéis (SUPER_ADMIN/TENANT_OWNER/MANAGER/SDR/...)
// que nunca era gravada no banco — qualquer usuário GESTOR/CLOSER/SDR/VISUALIZADOR real (a imensa
// maioria) caía no fallback `[] ` de permissões porque essas chaves não existiam na tabela antiga,
// e `isAdmin`/`canAccessAdminPanel` só reconheciam papéis (SUPER_ADMIN/TENANT_OWNER) que nenhum
// usuário jamais tem. Substituído pela hierarquia real, alinhada ao que o backend efetivamente
// autoriza via `requireRole` (ver src/shared/middlewares/requireRole.ts).
const ROLE_TITLES: Record<Role, string> = {
  ADMIN: 'Administrador',
  GESTOR: 'Gestor',
  CLOSER: 'Closer',
  SDR: 'SDR',
  VISUALIZADOR: 'Visualizador',
};

// Espelha os gates reais de `requireRole(['ADMIN', 'GESTOR'])` já usados nas rotas de
// companies/contacts/leads (exclusão) e `requireRole(['ADMIN'])` em team — não é um catálogo à
// parte: se o backend mudar quem pode o quê, este mapa precisa mudar junto (ver AGENTS.md sobre
// não reintroduzir um terceiro sistema de RBAC).
const ROLE_PERMISSIONS: Record<Role, string[]> = {
  ADMIN: [
    'crm.read',
    'crm.write',
    'crm.delete',
    'settings.manage',
    'users.manage',
    'billing.manage',
  ],
  GESTOR: ['crm.read', 'crm.write', 'crm.delete'],
  CLOSER: ['crm.read', 'crm.write'],
  SDR: ['crm.read', 'crm.write'],
  VISUALIZADOR: ['crm.read'],
};

function permissionsForRole(role: string): string[] {
  return isKnownRole(role) ? ROLE_PERMISSIONS[role] : [];
}

function titleForRole(role: string): string {
  return isKnownRole(role) ? ROLE_TITLES[role] : role;
}

// A sessão do better-auth carrega os campos adicionais configurados em src/lib/auth.ts
// (role/organizationId), mas o client não os tipa automaticamente — refletimos aqui o
// mesmo formato usado pelo middleware de autenticação do servidor (authenticateToken.ts).
interface SessionUser {
  id: string;
  name?: string | null;
  email: string;
  role?: string;
  organizationId?: string | null;
  mustChangePassword?: boolean;
  image?: string | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  const sessionUser = data?.user as SessionUser | undefined;

  const currentUser: UserSession | null = sessionUser
    ? (() => {
        // Fallback fail-closed: papel ausente/desconhecido nunca vira 'ADMIN' nem qualquer papel
        // com permissões — vira string vazia, que `isKnownRole`/`hasRequiredRole` sempre negam.
        const role = sessionUser.role || '';
        const permissions = permissionsForRole(role);
        return {
          id: sessionUser.id,
          name: sessionUser.name || sessionUser.email.split('@')[0],
          email: sessionUser.email,
          role,
          roleTitle: titleForRole(role),
          permissions,
          avatarBg: 'bg-gradient-to-r from-blue-500 to-indigo-500',
          mustChangePassword: !!sessionUser.mustChangePassword,
          organizationId: sessionUser.organizationId ?? null,
          image: sessionUser.image ?? null,
        };
      })()
    : null;

  // Contrato de sessão (sessionUser.organizationId, campo adicional do
  // better-auth configurado em src/lib/auth.ts e espelhado do middleware
  // authenticateToken.ts): estados explícitos para a fila offline.
  // - 'pending': sessão ainda não confirmada pelo servidor → suspensa;
  // - 'no-organization': autenticado sem organizationId (ausente/null) →
  //   suspensa, sem enfileirar sem dono (quarentena permanente) e sem
  //   sincronizar sob escopo errado; ao ganhar organização, liga o escopo;
  // - 'signed-out': sem sessão → suspensa;
  // - 'enabled': organizationId + id confirmados → fila namespacada
  //   tenant:usuário (sem isso o singleton usaria a fila global e poderia
  //   reenviar mutações de outra conta sob esta sessão).
  // A guarda síncrona ID223 só é liberada DEPOIS de setTenantScope concluir:
  // liberar antes abriria uma janela em que enqueue/sync rodariam no escopo
  // anterior (ou no global legado) sob a sessão nova. Token monotônico
  // descarta transições tardias; pendente/sem organização/sem sessão, a
  // guarda permanece fechada (fail-closed).
  const sessionState = isPending
    ? 'pending'
    : !currentUser
      ? 'signed-out'
      : currentUser.organizationId && currentUser.id
        ? 'enabled'
        : 'no-organization';
  const offlineScope =
    sessionState === 'enabled' && currentUser
      ? `${currentUser.organizationId}:${currentUser.id}`
      : null;
  const sessionUserId = sessionUser?.id ?? null;
  // Logout iniciado para este usuário: o efeito de sessão não pode religar
  // o escopo/guarda depois do fechamento síncrono do logout, mesmo se o
  // efeito/import resolver tarde e a sessão ainda constar autenticada.
  const loggedOutUserRef = useRef<string | null>(null);
  useEffect(() => {
    const guardToken = offlineScopeGuard.invalidate();
    if (loggedOutUserRef.current && loggedOutUserRef.current !== sessionUserId) {
      loggedOutUserRef.current = null;
    }
    let cancelled = false;
    void import('../features/mobile/offlineSync.service.js')
      .then(async ({ offlineSyncService }) => {
        await offlineSyncService.setTenantScope(offlineScope);
        if (
          !cancelled &&
          offlineScope &&
          sessionUserId &&
          loggedOutUserRef.current !== sessionUserId
        ) {
          offlineScopeGuard.release(guardToken, sessionUserId);
        }
      })
      .catch(() => {
        // Falha operacional de ligação do escopo não é engolida em silêncio
        // (sem dados de sessão no log): guarda segue fechada e o próximo
        // ciclo de sessão tenta de novo.
        console.error('[Auth] Falha ao ligar escopo offline da sessão.');
      });
    return () => {
      cancelled = true;
    };
  }, [offlineScope, sessionState, sessionUserId]);

  const logout = async () => {
    // ID223: fecha a guarda offline sincronamente, antes de qualquer await —
    // nenhum enqueue/sync da sessão que sai pode correr durante o logout.
    loggedOutUserRef.current = sessionUserId;
    offlineScopeGuard.invalidate();
    // OP-005: desregistra o aparelho de push ainda autenticado, para o token
    // não seguir recebendo push da conta anterior em aparelho compartilhado.
    try {
      const { unregisterNativePushDevice } = await import(
        '../features/notifications/pushRegistration.js'
      );
      await unregisterNativePushDevice();
    } catch {
      // Sem registro de push ou API indisponível — segue o logout normalmente.
    }
    // Suspende a sincronização ANTES de encerrar a sessão: nenhum envio sai
    // sob uma sessão em encerramento e retornos tardios não mutam a fila.
    try {
      const { offlineSyncService } = await import('../features/mobile/offlineSync.service.js');
      offlineSyncService.suspendSync();
    } catch {
      // Módulo offline indisponível: segue o logout (expurgo abaixo tenta de novo).
    }
    try {
      await authClient.signOut();
    } catch (err: any) {
      console.error('Erro ao encerrar sessão:', err);
    } finally {
      try {
        if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        }
      } catch {
        // Ignora erro de CacheStorage indisponível (contexto inseguro / navegador restrito)
      }
      // PEND-186 (Agente 88): purge de credenciais legadas em texto claro no localStorage
      // do WebView ('token', 'jwt', 'authToken', 'accessToken', etc. — ver
      // INSECURE_PLAINTEXT_KEYS em src/mobile/security/storage.ts). Builds antigos podiam
      // gravar essas chaves e nada as removia no logout; hoje a auth real é cookie de
      // sessão do better-auth, mas a chave residual sobreviveria ao signOut. Import
      // dinâmico pelo mesmo motivo do offlineSyncService abaixo (mobile fora do bundle
      // inicial de auth). Síncrono e à prova de falha: se o módulo não carregar, não há
      // nada a purgar além do que o bootstrap (src/main.tsx) já removeu.
      try {
        const { mobileTokenStorage } = await import('../mobile/security/storage.js');
        mobileTokenStorage.scrubInsecureLocalStorage();
      } catch {
        // Storage module indisponível — segue o logout normalmente.
      }
      // EXP-03: expurgo da fila offline criptografada (PII/LGPD e isolamento entre
      // usuários no mesmo dispositivo). Com a guarda invalidada no início do
      // logout, `clearQueue()` é total e determinístico: remove fila+idMap da
      // chave global legada e de todos os escopos namespacados
      // (`birthhub_offline_sync_queue_v1[:org:usuário]` e id_mappings), mesmo
      // se o efeito de sessão já tiver desligado o escopo antes deste finally.
      // Import dinâmico: mantém o subsistema mobile fora do bundle inicial de auth.
      // Ressalva Agente 24: `clearQueue()` aguarda `service.ready`, que depende de
      // IndexedDB/crypto — se travar, o logout ficaria pendurado SEM redirect.
      // Timeout de 3s garante que o redirect para /login nunca seja bloqueado
      // pelo expurgo (o resíduo, se houver, é purgado no próximo logout).
      try {
        const { offlineSyncService } = await import('../features/mobile/offlineSync.service.js');
        const purge = offlineSyncService.clearQueue().then(() => 'done' as const);
        const timeout = new Promise<'timeout'>((resolve) =>
          setTimeout(() => resolve('timeout'), 3000),
        );
        const outcome = await Promise.race([purge, timeout]);
        if (outcome === 'timeout') {
          console.warn(
            '[Auth] Expurgo da fila offline excedeu 3s no logout; seguindo para /login.',
          );
        }
        // Desliga o escopo após o expurgo: próxima sessão só sincroniza
        // depois de ligar o próprio escopo (tenant:usuário) confirmado.
        // Best-effort isolado (com teto próprio): falha ou trava aqui nunca
        // suprime o aviso do timeout acima nem segura o redirect — a
        // sincronização já foi suspensa no início do logout.
        try {
          await Promise.race([
            offlineSyncService.setTenantScope(null),
            new Promise<void>((resolve) => setTimeout(resolve, 1000)),
          ]);
        } catch {
          // Escopo segue suspenso pelo suspendSync; próximo login religa.
        }
      } catch (err) {
        console.error('Erro ao expurgar fila offline no logout:', err);
      }
      window.location.href = '/login';
    }
  };

  const isAdmin = currentUser ? hasRequiredRole(currentUser.role, ['ADMIN']) : false;
  const canAccessCommercialIntelligenceValue = currentUser
    ? canAccessCommercialIntelligence(currentUser.role)
    : false;
  const canAccessCopilotoIaValue = currentUser ? canAccessCopilotoIa(currentUser.role) : false;

  const canAccessAdminPanel = () => isAdmin;

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAdmin,
        logout,
        canAccessAdminPanel,
        canAccessCommercialIntelligence: canAccessCommercialIntelligenceValue,
        canAccessCopilotoIa: canAccessCopilotoIaValue,
        isPending,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}

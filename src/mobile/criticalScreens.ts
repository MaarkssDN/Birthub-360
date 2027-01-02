/**
 * N81 — Paridade das telas críticas no mobile (81 Enzo, Squad 80).
 *
 * Contrato puro (sem React/Capacitor) das três telas que o vendedor precisa
 * completas no celular — pipeline, tarefas e inbox — para a barra de
 * navegação inferior mobile e para deep links/push (N77) resolverem o mesmo
 * destino que a web já expõe em `AppLayout` (`/app/crm`, `/app/activities`,
 * `/app/mesa-tratamento`). Nenhuma rota nova é inventada aqui: se uma rota
 * sumir do AppLayout, `missingCriticalRoutes` denuncia em vez de a barra
 * apontar para o catch-all silenciosamente.
 *
 * Visibilidade por papel é só apresentação (não mostrar item que cairia em
 * 403 cru); a autorização real continua no backend/RequireRole da rota.
 * Papel desconhecido/ausente = fail-closed para a tela gated (inbox).
 */

export type CriticalScreenId = 'pipeline' | 'tarefas' | 'inbox';

export interface CriticalMobileScreen {
  readonly id: CriticalScreenId;
  /** Rótulo curto pt-BR para a barra inferior (cabe em ~1/3 da tela). */
  readonly label: string;
  /** Tab correspondente em `src/components/layout/tabMeta.ts` (fonte única). */
  readonly tab: 'crm' | 'activities' | 'mesa-tratamento';
  /** Rota real já registrada em AppLayout. */
  readonly route: string;
  /** Papéis que enxergam o item; `null` = qualquer usuário autenticado. */
  readonly visibleRoles: readonly string[] | null;
}

/** Espelha MESA_TRATAMENTO_ROLES do AppLayout (gate da rota /app/mesa-tratamento). */
export const INBOX_VISIBLE_ROLES: readonly string[] = Object.freeze([
  'ADMIN',
  'GESTOR',
  'CLOSER',
  'SDR',
]);

export const CRITICAL_MOBILE_SCREENS: readonly CriticalMobileScreen[] = Object.freeze([
  Object.freeze({
    id: 'pipeline',
    label: 'Pipeline',
    tab: 'crm',
    route: '/app/crm',
    visibleRoles: null,
  }),
  Object.freeze({
    id: 'tarefas',
    label: 'Tarefas',
    tab: 'activities',
    route: '/app/activities',
    visibleRoles: null,
  }),
  Object.freeze({
    id: 'inbox',
    label: 'Inbox',
    tab: 'mesa-tratamento',
    route: '/app/mesa-tratamento',
    visibleRoles: INBOX_VISIBLE_ROLES,
  }),
]);

function normalizePathname(pathname: unknown): string {
  if (typeof pathname !== 'string') return '';
  const path = pathname.split(/[?#]/, 1)[0].trim();
  if (path.length > 1 && path.endsWith('/')) return path.slice(0, -1);
  return path;
}

/**
 * Resolve a tela crítica de um pathname (deep link, push ou rota atual).
 * Sub-rota conta (`/app/crm/123` → pipeline); prefixo colado não conta
 * (`/app/crm360` NÃO é pipeline). Desconhecido → `null` (nunca chuta).
 */
export function resolveCriticalScreen(pathname: unknown): CriticalMobileScreen | null {
  const path = normalizePathname(pathname);
  if (!path) return null;
  for (const screen of CRITICAL_MOBILE_SCREENS) {
    if (path === screen.route || path.startsWith(`${screen.route}/`)) return screen;
  }
  return null;
}

/** Telas visíveis para o papel; gated some para papel fora da lista/ausente. */
export function visibleCriticalScreens(
  role: string | null | undefined,
): readonly CriticalMobileScreen[] {
  return CRITICAL_MOBILE_SCREENS.filter(
    (screen) => screen.visibleRoles === null || (role != null && screen.visibleRoles.includes(role)),
  );
}

export interface MobileBottomNavItem {
  readonly id: CriticalScreenId;
  readonly label: string;
  readonly route: string;
  readonly active: boolean;
  /** Badge já saneado: inteiro ≥ 0, teto de exibição em `badgeLabel`. */
  readonly badge: number;
  readonly badgeLabel: string | null;
  readonly ariaLabel: string;
}

function sanitizeBadge(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Modelo da barra inferior mobile: ordem fixa pipeline → tarefas → inbox,
 * item ativo pela rota atual, badge com teto "99+" e aria-label em pt-BR
 * anunciando pendências (leitor de tela não lê só o número solto).
 */
export function mobileBottomNavModel(input: {
  pathname?: unknown;
  role?: string | null;
  badges?: Partial<Record<CriticalScreenId, unknown>> | null;
}): readonly MobileBottomNavItem[] {
  const active = resolveCriticalScreen(input?.pathname);
  return visibleCriticalScreens(input?.role).map((screen) => {
    const badge = sanitizeBadge(input?.badges?.[screen.id]);
    const badgeLabel = badge === 0 ? null : badge > 99 ? '99+' : String(badge);
    return Object.freeze({
      id: screen.id,
      label: screen.label,
      route: screen.route,
      active: active?.id === screen.id,
      badge,
      badgeLabel,
      ariaLabel:
        badge === 0
          ? screen.label
          : `${screen.label}, ${badge} ${badge === 1 ? 'pendência' : 'pendências'}`,
    });
  });
}

/**
 * Guarda de paridade: dada a lista de rotas registradas (ex.: extraída do
 * AppLayout), devolve as telas críticas cuja rota NÃO existe mais — lista
 * vazia = paridade de rotas íntegra. Aceita rotas com ou sem o prefixo /app.
 */
export function missingCriticalRoutes(
  registeredRoutes: readonly string[],
): readonly CriticalMobileScreen[] {
  const registered = new Set(
    (registeredRoutes ?? []).map((route) => {
      const path = normalizePathname(route);
      return path.startsWith('/app/') || path === '/app' ? path : `/app/${path.replace(/^\//, '')}`;
    }),
  );
  return CRITICAL_MOBILE_SCREENS.filter((screen) => !registered.has(screen.route));
}

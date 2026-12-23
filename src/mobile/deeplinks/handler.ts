import { ACTIVE_NAV_TABS } from '../../lib/navigationBus.js';

// ACTIVE_NAV_TABS é ReadonlySet<TabType>; alargar para string evita casts nos lookups.
const VALID_DEEP_LINK_TABS: ReadonlySet<string> = ACTIVE_NAV_TABS;

/** Host canônico dos App/Universal Links (capacitor.config.ts DEFAULT_APP_URL). */
export const DEEP_LINK_HTTPS_HOSTS: ReadonlySet<string> = new Set(['app.birthhub360.com.br']);

/**
 * Query params que um deep link pode carregar. Qualquer outro parâmetro (token, auth,
 * tracking, etc.) é descartado — deep link é entrada não confiável (outro app, e-mail,
 * push) e nunca deve injetar estado arbitrário na rota interna.
 */
export const DEEP_LINK_QUERY_ALLOWLIST: ReadonlySet<string> = new Set([
  'lead',
  'deal',
  'contact',
  'company',
  'activity',
  'tab',
  'filtro',
  'funnel',
]);

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const MAX_DEEP_LINK_SEGMENTS = 6;
const MAX_QUERY_VALUE_LENGTH = 200;

export interface DeepLinkResolution {
  targetInternalRoute: string;
  requiresAuth: boolean;
  redirectToLogin: boolean;
  preservedTargetAfterLogin: string | null;
}

function sanitizeSegments(rawSegments: string[]): string[] | null {
  const segments = rawSegments.filter((segment) => segment.length > 0);
  if (segments.length > MAX_DEEP_LINK_SEGMENTS) return null;
  const clean: string[] = [];
  for (const segment of segments) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (!SAFE_SEGMENT.test(decoded) || decoded === '.' || decoded === '..') return null;
    clean.push(encodeURIComponent(decoded));
  }
  return clean;
}

function sanitizeQuery(searchParams: URLSearchParams): string {
  const kept = new URLSearchParams();
  for (const key of DEEP_LINK_QUERY_ALLOWLIST) {
    const value = searchParams.get(key);
    if (!value || value.length > MAX_QUERY_VALUE_LENGTH || /[\s\\]/.test(value)) continue;
    // funnel é enum do CrmBoard, não texto livre.
    if (key === 'funnel' && value !== 'Lead' && value !== 'Negocio') continue;
    kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : '';
}

/**
 * Contrato único de deep link do app (DEM-20261123-001 + FIX-PUSH-MOBILE-20261215,
 * Agente 84 — Pia).
 *
 * Fonte de verdade dos destinos: `ACTIVE_NAV_TABS` de `src/lib/navigationBus.ts` —
 * o mesmo conjunto que os espelhos nativos `VALID_TABS` (MainActivity.java, Android)
 * e `validTabs` (SceneDelegate.swift, iOS) são obrigados a replicar; a paridade dos
 * três lados é garantida por tests/unit/navigation/*-valid-tabs-parity.test.ts.
 *
 * Formatos aceitos:
 * - `birthhub360://<tab>[/segmentos][?lead=<id>]` — scheme custom declarado em
 *   AndroidManifest.xml e Info.plist. O host é o TabType; path profundo e query
 *   allowlistada são preservados para o push abrir a entidade, não só a aba.
 * - `https://app.birthhub360.com.br/app/<tab>[/...]` — App/Universal Link. Só https e
 *   só o host canônico: host estranho ou http caem em `/app` (antes qualquer host era
 *   aceito, risco de open-redirect se o handler fosse ligado à UI).
 *
 * Destino fora de ACTIVE_NAV_TABS, segmento inseguro ou formato desconhecido → `/app`
 * (o nativo mostra diálogo de erro; aqui o fallback seguro é o hub).
 */
export function parseNativeDeepLinkToRoute(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return '/app';
  }

  if (parsed.protocol === 'birthhub360:') {
    const tab = parsed.hostname.toLowerCase();
    if (!tab || tab === 'dashboard') {
      return '/app';
    }
    if (!VALID_DEEP_LINK_TABS.has(tab)) {
      return '/app';
    }
    const segments = sanitizeSegments(parsed.pathname.split('/'));
    if (segments === null) return '/app';
    const suffix = segments.length > 0 ? `/${segments.join('/')}` : '';
    return `/app/${tab}${suffix}${sanitizeQuery(parsed.searchParams)}`;
  }

  if (parsed.protocol === 'https:' && DEEP_LINK_HTTPS_HOSTS.has(parsed.hostname.toLowerCase())) {
    const segments = sanitizeSegments(parsed.pathname.split('/'));
    if (segments === null || segments[0] !== 'app') {
      return '/app';
    }
    if (segments.length === 1) {
      return '/app';
    }
    const tab = segments[1];
    if (tab === 'dashboard') {
      return '/app';
    }
    if (!VALID_DEEP_LINK_TABS.has(tab)) {
      return '/app';
    }
    return `/${segments.join('/')}${sanitizeQuery(parsed.searchParams)}`;
  }

  return '/app';
}

/**
 * Deep link que um push deve carregar para abrir a entidade de origem.
 * Sem entidade conhecida, abre a central de notificações — nunca inventa rota.
 */
export function buildPushDeepLink(entity?: string | null, entityId?: string | null): string {
  const id = entityId?.trim();
  if (id && /^[A-Za-z0-9_-]+$/.test(id)) {
    if (entity === 'lead') return `birthhub360://crm?lead=${encodeURIComponent(id)}`;
    // Deal vive no funil Negocio do CrmBoard, que lê funnel+lead (não existe ?deal=).
    if (entity === 'deal') return `birthhub360://crm?funnel=Negocio&lead=${encodeURIComponent(id)}`;
    if (entity === 'contact') return `birthhub360://contacts?contact=${encodeURIComponent(id)}`;
    if (entity === 'company') return `birthhub360://companies?company=${encodeURIComponent(id)}`;
    if (entity === 'activity') {
      return `birthhub360://activities?activity=${encodeURIComponent(id)}`;
    }
  }
  return 'birthhub360://notifications';
}

/** Rota interna da entidade de uma notificação, ou null se ela não leva a entidade. */
export function notificationEntityRoute(
  entity?: string | null,
  entityId?: string | null,
): string | null {
  const route = parseNativeDeepLinkToRoute(buildPushDeepLink(entity, entityId));
  return route === '/app/notifications' ? null : route;
}

export interface PendingDeepLinkStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PENDING_DEEP_LINK_KEY = 'birthhub360:pending-deep-link';

export class MobileDeepLinkRouter {
  private pendingTargetRoute: string | null = null;

  /**
   * Storage opcional (sessionStorage no WebView) para o alvo sobreviver ao
   * cold start + login. Sem storage, o alvo vive só em memória — o caminho
   * nativo atual já preserva via ProtectedRoute state.from; isto cobre o
   * handler quando ele for ligado ao listener de appUrlOpen.
   */
  constructor(private readonly storage?: PendingDeepLinkStorage) {
    const stored = this.storage?.getItem(PENDING_DEEP_LINK_KEY);
    // Só rota interna já resolvida é restaurada; qualquer outra coisa é descartada.
    if (stored?.startsWith('/app')) {
      this.pendingTargetRoute = stored;
    }
  }

  handleIncomingDeepLink(rawUrl: string, isAuthenticated: boolean): DeepLinkResolution {
    const targetInternalRoute = parseNativeDeepLinkToRoute(rawUrl);

    if (!isAuthenticated) {
      this.pendingTargetRoute = targetInternalRoute;
      this.storage?.setItem(PENDING_DEEP_LINK_KEY, targetInternalRoute);
      return {
        targetInternalRoute: '/login',
        requiresAuth: true,
        redirectToLogin: true,
        preservedTargetAfterLogin: targetInternalRoute,
      };
    }

    return {
      targetInternalRoute,
      requiresAuth: true,
      redirectToLogin: false,
      preservedTargetAfterLogin: null,
    };
  }

  consumePostLoginTarget(fallbackRoute: string = '/app'): string {
    const target = this.pendingTargetRoute ?? fallbackRoute;
    this.pendingTargetRoute = null;
    this.storage?.removeItem(PENDING_DEEP_LINK_KEY);
    return target;
  }
}

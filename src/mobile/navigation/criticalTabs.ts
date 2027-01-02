/**
 * N81 — Fiação das telas críticas mobile na navegação (31 Noa, Squad 30 shell).
 *
 * Contrato de rotas/abas sobre as rotas REAIS provadas pela 80 Navi (#1565):
 * pipeline = GET /api/leads, tarefas = GET /api/activities,
 * inbox = GET /api/whatsapp/conversations. O prefixo /api/crm360 NÃO existe
 * no backend e nunca é usado aqui.
 *
 * Este módulo NÃO importa `src/mobile/index.ts`: esse arquivo está em
 * consolidação G4 do 09 Silas (#1563 Alana × #1564 Davi × #1565 Navi) e a
 * escolha do canônico é dele. A fiação consome o cliente por porta estrutural
 * (ver MobileCriticalScreens.tsx), então sobrevive a qualquer desfecho.
 */

/** Alvo mínimo de toque (px) das abas e ações da navegação mobile. */
export const MOBILE_MIN_TOUCH_TARGET_PX = 44;

export type MobileCriticalTabId = 'pipeline' | 'tarefas' | 'inbox';

/** Capacidade do cliente de paridade (chaves de CRM360_PARITY_ENDPOINT_MAP). */
export type MobileCriticalCapability = 'dealsPipeline' | 'activitiesFeed' | 'omnichannelInbox';

export interface MobileCriticalTab {
  id: MobileCriticalTabId;
  label: string;
  /** Rota do app (shell autenticado) que monta a tela compacta. */
  routePath: string;
  /** Path relativo a /app/* para o <Route> do AppLayout. */
  routeSegment: string;
  capability: MobileCriticalCapability;
  /** Rota real do backend conferida pela Navi nos clientes web. */
  apiPath: string;
  /** Componente compacto da 86 Alana (#1563) montado nesta aba. */
  screenComponent: 'PipelineCompact' | 'TasksCompact' | 'InboxCompact';
  minTouchTargetPx: number;
}

export const MOBILE_CRITICAL_TABS: readonly MobileCriticalTab[] = [
  {
    id: 'pipeline',
    label: 'Pipeline',
    routePath: '/app/mobile/pipeline',
    routeSegment: 'mobile/pipeline',
    capability: 'dealsPipeline',
    apiPath: '/api/leads',
    screenComponent: 'PipelineCompact',
    minTouchTargetPx: MOBILE_MIN_TOUCH_TARGET_PX,
  },
  {
    id: 'tarefas',
    label: 'Tarefas',
    routePath: '/app/mobile/tarefas',
    routeSegment: 'mobile/tarefas',
    capability: 'activitiesFeed',
    apiPath: '/api/activities',
    screenComponent: 'TasksCompact',
    minTouchTargetPx: MOBILE_MIN_TOUCH_TARGET_PX,
  },
  {
    id: 'inbox',
    label: 'Inbox',
    routePath: '/app/mobile/inbox',
    routeSegment: 'mobile/inbox',
    capability: 'omnichannelInbox',
    apiPath: '/api/whatsapp/conversations',
    screenComponent: 'InboxCompact',
    minTouchTargetPx: MOBILE_MIN_TOUCH_TARGET_PX,
  },
] as const;

export function mobileCriticalTabById(id: MobileCriticalTabId): MobileCriticalTab {
  const tab = MOBILE_CRITICAL_TABS.find((candidate) => candidate.id === id);
  if (!tab) throw new Error(`Aba mobile crítica desconhecida: ${id}`);
  return tab;
}

/**
 * Resolve a aba ativa a partir do pathname. Aceita barra final e sub-rota de
 * detalhe (`/app/mobile/pipeline/<id>` mantém a aba Pipeline ativa); qualquer
 * outro caminho devolve null — nunca uma aba "chutada".
 */
export function resolveMobileCriticalTab(pathname: string): MobileCriticalTabId | null {
  const clean = pathname.trim().replace(/\/+$/, '');
  for (const tab of MOBILE_CRITICAL_TABS) {
    if (clean === tab.routePath || clean.startsWith(`${tab.routePath}/`)) return tab.id;
  }
  return null;
}

export function isMobileCriticalRoute(pathname: string): boolean {
  return resolveMobileCriticalTab(pathname) !== null;
}

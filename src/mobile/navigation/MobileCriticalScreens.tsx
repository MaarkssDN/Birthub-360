import React, { useCallback, useEffect, useState } from 'react';
import { Route } from 'react-router-dom';
import type {
  MobileInboxThreadInput,
  MobilePipelineDealInput,
  MobileTaskInput,
} from '../parity/criticalScreens.js';
import { InboxCompact, PipelineCompact, TasksCompact } from '../ui/CriticalScreensCompact.js';
import { adaptInboxPayload, adaptPipelinePayload, adaptTasksPayload } from './adapters.js';
import {
  MOBILE_CRITICAL_TABS,
  type MobileCriticalTabId,
  mobileCriticalTabById,
} from './criticalTabs.js';

/**
 * N81 — Fiação das telas críticas mobile (31 Noa, Squad 30 shell; handoff da
 * 86 Alana). Abas pipeline/tarefas/inbox apontando para PipelineCompact /
 * TasksCompact / InboxCompact (#1563), alimentadas pelo contrato de rotas
 * reais da 80 Navi (#1565): /api/leads, /api/activities,
 * /api/whatsapp/conversations — nunca /api/crm360 (inexistente).
 *
 * O cliente entra por porta estrutural, sem importar `src/mobile/index.ts`
 * (em consolidação G4 do 09 Silas: #1563 × #1564 × #1565) e sem implementar
 * transporte (81 Enzo) nem drag (83 Ceci): quem monta injeta o
 * MobileCrm360ParityClient já ligado ao transporte autenticado e o tenant da
 * sessão (organizationId). Sem tenant, nenhuma requisição sai e a tela mostra
 * erro explícito — nunca dado fabricado (§25/§30).
 */

/** Porta estrutural do cliente de paridade no contrato Navi (#1565). */
export interface MobileCriticalClientPort {
  fetchDealsPipeline<T>(params: { tenantId: string; funnel?: string; limit?: number }): Promise<T>;
  fetchActivitiesFeed<T>(params: { tenantId: string; limit?: number }): Promise<T>;
  fetchOmnichannelInbox<T>(params: { tenantId: string }): Promise<T>;
}

export interface MobileCriticalScreensProps {
  client: MobileCriticalClientPort;
  /** Tenant da sessão (organizationId); null = sessão sem organização. */
  tenantId: string | null;
  onSelectDeal?: (dealId: string) => void;
  onSelectTask?: (taskId: string) => void;
  onSelectThread?: (threadId: string) => void;
}

/* Barra de abas ------------------------------------------------------- */

export interface MobileCriticalTabBarProps {
  activeTab: MobileCriticalTabId;
  onSelectTab?: (tab: MobileCriticalTabId, routePath: string) => void;
}

/** Abas com alvo de toque ≥44px e aria-current na aba ativa. */
export const MobileCriticalTabBar: React.FC<MobileCriticalTabBarProps> = ({
  activeTab,
  onSelectTab,
}) => (
  <nav aria-label="Telas críticas" data-testid="mobile-critical-tabbar" className="flex w-full">
    {MOBILE_CRITICAL_TABS.map((tab) => (
      <a
        key={tab.id}
        href={tab.routePath}
        data-testid={`mobile-critical-tab-${tab.id}`}
        aria-current={tab.id === activeTab ? 'page' : undefined}
        style={{ minHeight: tab.minTouchTargetPx, minWidth: tab.minTouchTargetPx }}
        className="flex flex-1 items-center justify-center px-3 py-2 text-sm font-medium"
        onClick={
          onSelectTab
            ? (event) => {
                event.preventDefault();
                onSelectTab(tab.id, tab.routePath);
              }
            : undefined
        }
      >
        {tab.label}
      </a>
    ))}
  </nav>
);

/* Tela de uma aba ----------------------------------------------------- */

interface LoadState<T> {
  items: T[];
  isLoading: boolean;
  errorMessage: string | null;
  lastSyncedAt: number | null;
}

const INITIAL_STATE = { items: [], isLoading: true, errorMessage: null, lastSyncedAt: null };

function useCriticalLoad<T>(
  load: (tenantId: string) => Promise<T[]>,
  tenantId: string | null,
  depsKey: string,
): LoadState<T> & { retry: () => void } {
  const [state, setState] = useState<LoadState<T>>(INITIAL_STATE);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    if (!tenantId?.trim()) {
      setState({
        items: [],
        isLoading: false,
        errorMessage: 'Sessão sem organização — não foi possível carregar esta tela.',
        lastSyncedAt: null,
      });
      return;
    }
    setState((previous) => ({ ...previous, isLoading: true, errorMessage: null }));
    load(tenantId)
      .then((items) => {
        if (cancelled) return;
        setState({ items, isLoading: false, errorMessage: null, lastSyncedAt: Date.now() });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState((previous) => ({
          ...previous,
          isLoading: false,
          errorMessage:
            error instanceof Error && error.message.trim()
              ? error.message
              : 'Não foi possível carregar. Tente novamente.',
        }));
      });
    return () => {
      cancelled = true;
    };
    // depsKey identifica aba+cliente; attempt força nova tentativa no retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, depsKey, attempt]);

  return { ...state, retry };
}

export interface MobileCriticalScreenProps extends MobileCriticalScreensProps {
  tab: MobileCriticalTabId;
  /** Mostra a barra de abas acima da tela (padrão: sim). */
  showTabBar?: boolean;
  onSelectTab?: (tab: MobileCriticalTabId, routePath: string) => void;
}

export const MobileCriticalScreen: React.FC<MobileCriticalScreenProps> = (props) => {
  const tab = mobileCriticalTabById(props.tab);
  const client = props.client;
  const active = useCriticalLoad<unknown>(
    async (tenantId) => {
      if (props.tab === 'pipeline') {
        return adaptPipelinePayload(await client.fetchDealsPipeline({ tenantId }));
      }
      if (props.tab === 'tarefas') {
        return adaptTasksPayload(await client.fetchActivitiesFeed({ tenantId }));
      }
      return adaptInboxPayload(await client.fetchOmnichannelInbox({ tenantId }));
    },
    props.tenantId,
    props.tab,
  );
  const shared = {
    isLoading: active.isLoading,
    errorMessage: active.errorMessage,
    lastSyncedAt: active.lastSyncedAt,
  };

  return (
    <section aria-label={tab.label} data-testid={`mobile-critical-screen-${tab.id}`}>
      {props.showTabBar === false ? null : (
        <MobileCriticalTabBar activeTab={tab.id} onSelectTab={props.onSelectTab} />
      )}
      {props.tab === 'pipeline' ? (
        <PipelineCompact
          {...shared}
          deals={active.items as MobilePipelineDealInput[]}
          onSelectDeal={props.onSelectDeal}
        />
      ) : props.tab === 'tarefas' ? (
        <TasksCompact
          {...shared}
          tasks={active.items as MobileTaskInput[]}
          onSelectTask={props.onSelectTask}
        />
      ) : (
        <InboxCompact
          {...shared}
          threads={active.items as MobileInboxThreadInput[]}
          onSelectThread={props.onSelectThread}
        />
      )}
      {active.errorMessage ? (
        <button
          type="button"
          data-testid="mobile-critical-retry"
          className="mx-3 my-2 flex min-h-11 items-center justify-center rounded-lg border px-4 py-2 text-sm font-medium"
          onClick={active.retry}
        >
          Tentar novamente
        </button>
      ) : null}
    </section>
  );
};

/**
 * Rotas prontas para montar dentro do <Routes> do AppLayout (paths relativos
 * a /app/*): mobile/pipeline, mobile/tarefas, mobile/inbox. A montagem em si
 * fica para depois da consolidação G4 (#1563/#1564/#1565) + transporte do
 * Enzo, para não importar tela/cliente ainda não mergeados no shell.
 */
export function mobileCriticalRoutes(props: MobileCriticalScreensProps): React.ReactElement[] {
  return MOBILE_CRITICAL_TABS.map((tab) => (
    <Route
      key={tab.id}
      path={tab.routeSegment}
      element={<MobileCriticalScreen {...props} tab={tab.id} />}
    />
  ));
}

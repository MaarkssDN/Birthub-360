import React from 'react';
import {
  buildMobileInboxView,
  buildMobilePipelineView,
  buildMobileTasksView,
  resolveMobileScreenState,
  type MobileInboxThreadInput,
  type MobilePipelineDealInput,
  type MobileScreenState,
  type MobileTaskInput,
} from '../parity/criticalScreens.js';

/**
 * N81 — Telas críticas compactas do mobile (86 Alana, Squad 80):
 * pipeline, tarefas e inbox com a mesma informação das telas web, em lista
 * vertical de uma mão só. Estados explícitos (§25): carregando, vazio, erro,
 * desatualizado e pronto — nunca dado inventado para preencher a tela.
 * Alvos de toque com altura mínima de 44px e rótulos acessíveis.
 */

export interface MobileScreenChromeProps {
  state: MobileScreenState;
  errorMessage?: string | null;
  emptyLabel: string;
  children: React.ReactNode;
}

export const MobileScreenChrome: React.FC<MobileScreenChromeProps> = ({
  state,
  errorMessage,
  emptyLabel,
  children,
}) => {
  if (state === 'loading') {
    return (
      <div data-testid="mobile-screen-loading" role="status" className="px-3 py-6 text-sm">
        Carregando…
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div data-testid="mobile-screen-error" role="alert" className="px-3 py-6 text-sm">
        {errorMessage?.trim() ? errorMessage : 'Não foi possível carregar. Tente novamente.'}
      </div>
    );
  }
  if (state === 'empty') {
    return (
      <div data-testid="mobile-screen-empty" className="px-3 py-6 text-sm">
        {emptyLabel}
      </div>
    );
  }
  return (
    <div className="w-full max-w-full overflow-x-hidden">
      {state === 'stale' ? (
        <p data-testid="mobile-screen-stale" role="status" className="px-3 pt-2 text-xs">
          Dados desatualizados — mostrando a última sincronização.
        </p>
      ) : null}
      {children}
    </div>
  );
};

interface ScreenQueryProps {
  isLoading?: boolean;
  errorMessage?: string | null;
  lastSyncedAt?: number | null;
  now?: number;
}

function screenState(props: ScreenQueryProps, itemCount: number): MobileScreenState {
  return resolveMobileScreenState({
    isLoading: props.isLoading ?? false,
    errorMessage: props.errorMessage ?? null,
    itemCount,
    lastSyncedAt: props.lastSyncedAt ?? null,
    now: props.now,
  });
}

const rowClass =
  'flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-lg border ' +
  'border-slate-200 px-3 py-2 text-left dark:border-slate-800';

/* Pipeline ---------------------------------------------------------- */

export interface PipelineCompactProps extends ScreenQueryProps {
  deals: readonly MobilePipelineDealInput[];
  onSelectDeal?: (dealId: string) => void;
}

export const PipelineCompact: React.FC<PipelineCompactProps> = (props) => {
  const view = buildMobilePipelineView(props.deals, { now: props.now });
  return (
    <MobileScreenChrome
      state={screenState(props, view.totalDeals)}
      errorMessage={props.errorMessage}
      emptyLabel="Nenhum negócio no pipeline."
    >
      <div data-testid="mobile-pipeline-compact" className="space-y-4 px-2 py-2">
        {view.stages.map((stage) => (
          <section key={stage.stageId} aria-label={`Etapa ${stage.stageLabel}`}>
            <header className="flex items-baseline justify-between gap-2 px-1">
              <h2 className="text-sm font-semibold">{stage.stageLabel}</h2>
              <span className="text-xs">
                {stage.dealCount} negócio(s) · {stage.totalValueLabel}
                {stage.dealsWithoutValue > 0 ? ` · ${stage.dealsWithoutValue} sem valor` : ''}
              </span>
            </header>
            <div className="mt-1 space-y-2">
              {stage.deals.map((deal) => (
                <button
                  key={deal.id}
                  type="button"
                  data-testid={`mobile-deal-${deal.id}`}
                  aria-label={`Negócio ${deal.title}, ${deal.valueLabel}${
                    deal.isStale ? `, parado há ${deal.staleDays} dias` : ''
                  }`}
                  className={rowClass}
                  onClick={() => props.onSelectDeal?.(deal.id)}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium">{deal.title}</span>
                    <span className="shrink-0 text-sm font-semibold">{deal.valueLabel}</span>
                  </span>
                  {deal.company ? (
                    <span className="truncate text-xs text-slate-500">{deal.company}</span>
                  ) : null}
                  {deal.isStale ? (
                    <span className="text-xs font-medium">
                      Parado há {deal.staleDays} dias — retomar contato
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </MobileScreenChrome>
  );
};

/* Tarefas ----------------------------------------------------------- */

export interface TasksCompactProps extends ScreenQueryProps {
  tasks: readonly MobileTaskInput[];
  onSelectTask?: (taskId: string) => void;
}

export const TasksCompact: React.FC<TasksCompactProps> = (props) => {
  const view = buildMobileTasksView(props.tasks, { now: props.now });
  return (
    <MobileScreenChrome
      state={screenState(props, view.pendingCount)}
      errorMessage={props.errorMessage}
      emptyLabel="Nenhuma tarefa pendente."
    >
      <div data-testid="mobile-tasks-compact" className="space-y-2 px-2 py-2">
        {view.overdueCount > 0 ? (
          <p role="status" className="px-1 text-xs font-medium">
            {view.overdueCount} tarefa(s) vencida(s) — comece por elas.
          </p>
        ) : null}
        {view.queue.map((task) => (
          <button
            key={task.id}
            type="button"
            data-testid={`mobile-task-${task.id}`}
            aria-label={`Tarefa ${task.title}, ${task.dueLabel}`}
            className={rowClass}
            onClick={() => props.onSelectTask?.(task.id)}
          >
            <span className="min-w-0 truncate text-sm font-medium">{task.title}</span>
            <span className="text-xs text-slate-500">
              {task.dueLabel}
              {task.leadName ? ` · ${task.leadName}` : ''}
            </span>
          </button>
        ))}
      </div>
    </MobileScreenChrome>
  );
};

/* Inbox ------------------------------------------------------------- */

export interface InboxCompactProps extends ScreenQueryProps {
  threads: readonly MobileInboxThreadInput[];
  onSelectThread?: (threadId: string) => void;
}

export const InboxCompact: React.FC<InboxCompactProps> = (props) => {
  const view = buildMobileInboxView(props.threads, { now: props.now });
  return (
    <MobileScreenChrome
      state={screenState(props, view.threads.length)}
      errorMessage={props.errorMessage}
      emptyLabel="Nenhuma conversa na caixa de entrada."
    >
      <div data-testid="mobile-inbox-compact" className="space-y-2 px-2 py-2">
        {view.threads.map((thread) => (
          <button
            key={thread.id}
            type="button"
            data-testid={`mobile-thread-${thread.id}`}
            aria-label={`Conversa com ${thread.contactName} via ${thread.channelLabel}${
              thread.isUnread ? `, ${thread.unreadCount} mensagem(ns) não lida(s)` : ''
            }${thread.waitingLabel ? `, ${thread.waitingLabel.toLowerCase()}` : ''}`}
            className={rowClass}
            onClick={() => props.onSelectThread?.(thread.id)}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-medium">{thread.contactName}</span>
              {thread.isUnread ? (
                <span
                  className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                >
                  {thread.unreadCount} nova(s)
                </span>
              ) : null}
            </span>
            <span className="truncate text-xs text-slate-500">
              {thread.channelLabel}
              {thread.waitingLabel ? ` · ${thread.waitingLabel}` : ''}
              {thread.preview ? ` · ${thread.preview}` : ''}
            </span>
          </button>
        ))}
      </div>
    </MobileScreenChrome>
  );
};

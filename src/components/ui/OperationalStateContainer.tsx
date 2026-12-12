import type * as React from 'react';
import { cn } from '../../lib/utils.js';
import { EmptyState } from '../feedback/EmptyState.js';
import { ErrorState } from '../feedback/ErrorState.js';
import { LoadingState } from '../feedback/LoadingState.js';
import { StaleDataIndicator } from '../feedback/StaleDataIndicator.js';
import { Skeleton } from './Skeleton.js';

export type OperationalStateType = 'loading' | 'empty' | 'error' | 'stale' | 'ready';

export interface EmptyStateConfig {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export interface ErrorStateConfig {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export interface StaleStateConfig {
  lastUpdated?: string | Date;
  message?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export interface OperationalStateContainerProps {
  state: OperationalStateType;
  children: React.ReactNode;
  className?: string;
  loadingSkeleton?: React.ReactNode;
  empty?: EmptyStateConfig;
  error?: ErrorStateConfig;
  stale?: StaleStateConfig;
}

function DefaultLoadingSkeleton() {
  return (
    <div className="space-y-4 w-full p-2" data-testid="operational-loading-skeleton">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
      </div>
      <Skeleton className="h-64 rounded-2xl w-full" />
    </div>
  );
}

/**
 * Container dos 4 estados obrigatórios (Loading/Empty/Error/Stale) + ready.
 *
 * Onda 0 de estados de UI (Agente 32 — Ema, decisão D1): a renderização de
 * cada estado delega aos componentes canônicos de `components/feedback`
 * (S30-03), que carregam a semântica ARIA — loading/empty/stale com
 * role="status" + aria-live="polite" (loading também aria-busy) e error com
 * role="alert". A API pública deste container não muda: consumidores
 * existentes ganham o anúncio para leitores de tela sem alterar código.
 */
export function OperationalStateContainer({
  state,
  children,
  className,
  loadingSkeleton,
  empty,
  error,
  stale,
}: OperationalStateContainerProps) {
  // 1. Loading State
  if (state === 'loading') {
    return (
      <LoadingState
        variant="skeleton"
        skeleton={loadingSkeleton ?? <DefaultLoadingSkeleton />}
        className={className}
      />
    );
  }

  // 2. Empty State
  if (state === 'empty') {
    return (
      <div className={cn('w-full', className)}>
        <EmptyState
          title={empty?.title ?? 'Nenhum registro encontrado'}
          description={
            empty?.description ??
            'Inicie adicionando novas oportunidades ou importando dados para ativar este módulo.'
          }
          actionLabel={empty?.actionLabel}
          onAction={empty?.onAction}
          icon={empty?.icon}
        />
      </div>
    );
  }

  // 3. Error State (causa raiz observável + retry sem deslogar)
  if (state === 'error') {
    return (
      <ErrorState
        title={error?.title ?? 'Falha de comunicação operacional'}
        message={
          error?.message ??
          'Não foi possível carregar os dados atualizados deste módulo. Verifique a conexão com os serviços e tente novamente.'
        }
        onRetry={error?.onRetry}
        retryLabel={error?.retryLabel ?? 'Tentar Novamente'}
        className={className}
      />
    );
  }

  // 4. Stale State & Ready State
  // When stale: show warning bar with timestamp, keep previous data visible!
  return (
    <div className={cn('relative w-full', className)}>
      {state === 'stale' && (
        <StaleDataIndicator
          message={stale?.message ?? 'Dados em cache local (modo offline/resiliente).'}
          lastUpdated={stale?.lastUpdated}
          onRefresh={stale?.onRefresh}
          isRefreshing={stale?.isRefreshing}
        />
      )}

      {children}
    </div>
  );
}

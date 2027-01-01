import { useMemo } from 'react';

/**
 * useUIState — Agente 32 (Ema), Onda ONDA-DESIGN-PREMIUM-2026-11-24.
 * Revisado em FIX-ESTADOS-UI-EMA-20261215 (15/12/2026).
 *
 * Normaliza o ciclo de vida de dados assíncronos de uma tela nos 4 estados
 * canônicos (loading / error / empty / stale) para que features escolham
 * UM componente de estado por render, em vez de ifs espalhados.
 *
 * Componentes canônicos: `src/components/feedback/` (LoadingState,
 * ErrorState, EmptyState, StaleDataIndicator) ou o container
 * `OperationalStateContainer` (`state={state.kind}`), cujo vocabulário
 * ('loading' | 'empty' | 'error' | 'stale' | 'ready') é o mesmo daqui.
 * Os `*StateV2` de `src/components/states/v2/` NÃO são o caminho canônico.
 *
 * Regra central (stale-while-revalidate): dado já exibido nunca some por
 * causa de refetch ou de erro de atualização.
 *   - loading inicial (sem dados)      -> 'loading' (bloqueante)
 *   - erro sem dados                   -> 'error'   (bloqueante, retry)
 *   - erro COM dados                   -> 'stale'   (dados + aviso/refresh)
 *   - refetch com dados                -> 'ready'/'stale' + isRefreshing
 *   - vazio confirmado                 -> 'empty'   (bloqueante)
 *   - dado em cache/desatualizado      -> 'stale'   (não bloqueante)
 *
 * Uso:
 *   const state = useUIState({
 *     isLoading: query.isLoading,
 *     isFetching: query.isFetching,
 *     isError: query.isError,
 *     hasData: query.data !== undefined,
 *     isEmpty: (query.data ?? []).length === 0,
 *     isStale: query.isStale,
 *   });
 *   if (state.kind === 'loading') return <LoadingState variant="skeleton" />;
 *   if (state.kind === 'error')   return <ErrorState onRetry={refetch} ... />;
 *   if (state.kind === 'empty')   return <EmptyState ... />;
 *   return (
 *     <>
 *       {state.kind === 'stale' && (
 *         <StaleDataIndicator onRefresh={refetch} isRefreshing={state.isRefreshing} />
 *       )}
 *       <Conteudo />
 *     </>
 *   );
 */

export type UIStateKind = 'loading' | 'error' | 'empty' | 'stale' | 'ready';

export interface UIStateInput {
  /** Carregamento inicial (sem dados ainda), ex.: `query.isLoading`. */
  isLoading?: boolean;
  /** Qualquer busca em andamento, incluindo refetch, ex.: `query.isFetching`. */
  isFetching?: boolean;
  isError?: boolean;
  /**
   * Há dados exibíveis (mesmo que em cache). Quando true, erro/refetch não
   * bloqueiam a tela: o estado degrada para 'stale'/'ready' com aviso.
   * Omitir mantém o comportamento legado (erro/loading sempre bloqueantes).
   */
  hasData?: boolean;
  /** Só avaliado quando não há loading inicial nem erro sem dados. */
  isEmpty?: boolean;
  /** Dados servidos de cache — exibidos com StaleDataIndicator, não bloqueiam. */
  isStale?: boolean;
}

export interface UIState {
  kind: UIStateKind;
  /** true quando a tela deve renderizar bloqueio (loading/error/empty). */
  blocking: boolean;
  /** Há dados exibíveis por trás do estado atual. */
  hasData: boolean;
  /** Refetch em andamento com dados na tela (spinner discreto, sem bloquear). */
  isRefreshing: boolean;
  /** Dado desatualizado ou atualização falhou — mostrar aviso de stale. */
  isStale: boolean;
  /** Houve erro (bloqueante sem dados; degradado para stale com dados). */
  hasError: boolean;
}

/**
 * Resolução pura do estado — testável sem React e reutilizável fora de
 * componentes (ex.: decidir o `state` do OperationalStateContainer).
 */
export function resolveUIState(input: UIStateInput): UIState {
  const hasData = input.hasData ?? false;
  const hasError = input.isError ?? false;
  const isRefreshing = hasData && (input.isFetching ?? false);
  // Erro com dados na tela = dado potencialmente desatualizado, não tela de erro.
  const isStale = (input.isStale ?? false) || (hasError && hasData);

  let kind: UIStateKind;
  if ((input.isLoading ?? false) && !hasData) {
    kind = 'loading';
  } else if (hasError && !hasData) {
    kind = 'error';
  } else if (input.isEmpty ?? false) {
    // Vazio confirmado vence stale: não há conteúdo para manter na tela.
    // O aviso de desatualização continua acessível via `isStale`.
    kind = 'empty';
  } else if (isStale) {
    kind = 'stale';
  } else {
    kind = 'ready';
  }

  return {
    kind,
    blocking: kind === 'loading' || kind === 'error' || kind === 'empty',
    hasData,
    isRefreshing,
    isStale,
    hasError,
  };
}

export function useUIState(input: UIStateInput): UIState {
  const { isLoading, isFetching, isError, hasData, isEmpty, isStale } = input;
  return useMemo(
    () => resolveUIState({ isLoading, isFetching, isError, hasData, isEmpty, isStale }),
    [isLoading, isFetching, isError, hasData, isEmpty, isStale],
  );
}

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useUIState } from '../use-ui-state.js';

describe('useUIState', () => {
  it('ready e não bloqueante quando nenhum estado está ativo', () => {
    const { result } = renderHook(() => useUIState({}));
    expect(result.current).toEqual({ kind: 'ready', blocking: false });
  });

  it('loading tem prioridade sobre error, empty e stale, e bloqueia', () => {
    const { result } = renderHook(() =>
      useUIState({ isLoading: true, isError: true, isEmpty: true, isStale: true }),
    );
    expect(result.current).toEqual({ kind: 'loading', blocking: true });
  });

  it('error tem prioridade sobre empty e stale, e bloqueia', () => {
    const { result } = renderHook(() =>
      useUIState({ isError: true, isEmpty: true, isStale: true }),
    );
    expect(result.current).toEqual({ kind: 'error', blocking: true });
  });

  it('empty tem prioridade sobre stale, e bloqueia', () => {
    const { result } = renderHook(() => useUIState({ isEmpty: true, isStale: true }));
    expect(result.current).toEqual({ kind: 'empty', blocking: true });
  });

  it('stale não bloqueia: conteúdo continua visível com indicador', () => {
    const { result } = renderHook(() => useUIState({ isStale: true }));
    expect(result.current).toEqual({ kind: 'stale', blocking: false });
  });

  it('reage à mudança de entrada (loading -> ready)', () => {
    const { result, rerender } = renderHook(
      ({ isLoading }: { isLoading: boolean }) => useUIState({ isLoading }),
      { initialProps: { isLoading: true } },
    );
    expect(result.current.kind).toBe('loading');
    rerender({ isLoading: false });
    expect(result.current).toEqual({ kind: 'ready', blocking: false });
  });
});

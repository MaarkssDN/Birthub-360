import { describe, expect, it } from 'vitest';
import { resolveUIState } from '../use-ui-state.js';

describe('resolveUIState — estados bloqueantes (sem dados)', () => {
  it('loading inicial sem dados bloqueia', () => {
    expect(resolveUIState({ isLoading: true })).toMatchObject({
      kind: 'loading',
      blocking: true,
      hasData: false,
    });
  });

  it('erro sem dados bloqueia com hasError', () => {
    expect(resolveUIState({ isError: true })).toMatchObject({
      kind: 'error',
      blocking: true,
      hasError: true,
      isStale: false,
    });
  });

  it('loading vence erro quando ainda não há dados', () => {
    expect(resolveUIState({ isLoading: true, isError: true }).kind).toBe('loading');
  });

  it('vazio confirmado bloqueia', () => {
    expect(resolveUIState({ hasData: true, isEmpty: true })).toMatchObject({
      kind: 'empty',
      blocking: true,
    });
  });
});

describe('resolveUIState — stale-while-revalidate (com dados)', () => {
  it('erro COM dados degrada para stale, sem bloquear nem esconder o conteúdo', () => {
    expect(resolveUIState({ isError: true, hasData: true })).toMatchObject({
      kind: 'stale',
      blocking: false,
      hasError: true,
      isStale: true,
    });
  });

  it('refetch com dados não volta para loading; sinaliza isRefreshing', () => {
    expect(resolveUIState({ isLoading: true, isFetching: true, hasData: true })).toMatchObject({
      kind: 'ready',
      blocking: false,
      isRefreshing: true,
    });
  });

  it('dado em cache é stale não bloqueante', () => {
    expect(resolveUIState({ hasData: true, isStale: true })).toMatchObject({
      kind: 'stale',
      blocking: false,
      isRefreshing: false,
    });
  });

  it('stale + refetch mantém stale com isRefreshing (banner com spinner)', () => {
    expect(resolveUIState({ hasData: true, isStale: true, isFetching: true })).toMatchObject({
      kind: 'stale',
      isRefreshing: true,
    });
  });

  it('vazio + stale: empty bloqueia, mas isStale continua exposto para o aviso', () => {
    expect(resolveUIState({ hasData: true, isEmpty: true, isStale: true })).toMatchObject({
      kind: 'empty',
      blocking: true,
      isStale: true,
    });
  });
});

describe('resolveUIState — compatibilidade e defaults', () => {
  it('sem hasData, mantém o comportamento legado (erro/loading bloqueantes)', () => {
    expect(resolveUIState({ isError: true, isStale: true }).kind).toBe('error');
    expect(resolveUIState({ isStale: true }).kind).toBe('stale');
  });

  it('entrada vazia é ready não bloqueante', () => {
    expect(resolveUIState({})).toEqual({
      kind: 'ready',
      blocking: false,
      hasData: false,
      isRefreshing: false,
      isStale: false,
      hasError: false,
    });
  });

  it('isFetching sem dados não é refreshing (é loading inicial)', () => {
    expect(resolveUIState({ isFetching: true }).isRefreshing).toBe(false);
  });
});

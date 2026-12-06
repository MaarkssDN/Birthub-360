// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { SetURLSearchParams } from 'react-router-dom';
import { useCrmBoardUrlParams } from '../../../src/hooks/useCrmBoardUrlParams.js';

// O hook só usa `useCallback` para memoizar handlers — sem estado nem efeitos.
// Chamar a identidade permite testar a lógica de URL sem renderer/DOM.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, useCallback: (fn: unknown) => fn };
});

vi.mock('../../../src/lib/soundEffects.js', () => ({
  SoundFX: {
    play: vi.fn(),
  },
}));

function setup(options?: { funnelProp?: 'Lead' | 'Negocio' }) {
  const setSearchParamsMock = vi.fn();
  const setSearchParams = setSearchParamsMock as unknown as SetURLSearchParams;
  const clearSelection = vi.fn();
  const handlers = useCrmBoardUrlParams({
    funnelProp: options?.funnelProp,
    setSearchParams,
    clearSelection,
  });
  return { handlers, setSearchParamsMock, clearSelection };
}

type SearchParamsInit = ConstructorParameters<typeof URLSearchParams>[0];

function lastParams(setSearchParamsMock: ReturnType<typeof vi.fn>, prev: SearchParamsInit) {
  const [updater, nav] = setSearchParamsMock.mock.calls.at(-1) as [
    (p: URLSearchParams) => URLSearchParams,
    { replace: boolean },
  ];
  return { next: updater(new URLSearchParams(prev)), nav };
}

describe('useCrmBoardUrlParams — handleFunnelChange', () => {
  it('Lead → Negocio preserva owner/q/enrichment/temp, grava funnel e remove lead', () => {
    const { handlers, setSearchParamsMock, clearSelection } = setup();

    handlers.handleFunnelChange('Negocio');

    const { next, nav } = lastParams(
      setSearchParamsMock,
      'funnel=Lead&owner=u1&q=acme&enrichment=ok&temp=Quente&lead=L9',
    );
    expect(next.get('funnel')).toBe('Negocio');
    expect(next.get('owner')).toBe('u1');
    expect(next.get('q')).toBe('acme');
    expect(next.get('enrichment')).toBe('ok');
    expect(next.get('temp')).toBe('Quente');
    expect(next.has('lead')).toBe(false);
    expect(nav).toEqual({ replace: true });
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it('Negocio → Lead remove funnel e preserva os demais params', () => {
    const { handlers, setSearchParamsMock } = setup();

    handlers.handleFunnelChange('Lead');

    const { next } = lastParams(
      setSearchParamsMock,
      'funnel=Negocio&owner=u2&q=x&enrichment=pending&temp=Frio&lead=L1',
    );
    expect(next.has('funnel')).toBe(false);
    expect(next.get('owner')).toBe('u2');
    expect(next.get('q')).toBe('x');
    expect(next.get('enrichment')).toBe('pending');
    expect(next.get('temp')).toBe('Frio');
    expect(next.has('lead')).toBe(false);
  });

  it('com funnelProp definido não escreve na URL nem limpa seleção', () => {
    const { handlers, setSearchParamsMock, clearSelection } = setup({ funnelProp: 'Negocio' });

    handlers.handleFunnelChange('Lead');

    expect(setSearchParamsMock).not.toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
  });
});

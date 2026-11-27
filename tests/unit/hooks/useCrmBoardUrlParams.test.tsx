import { act, renderHook } from '@testing-library/react';
import type { SetURLSearchParams } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCrmBoardUrlParams } from '../../../src/hooks/useCrmBoardUrlParams.js';
import { SoundFX } from '../../../src/lib/soundEffects.js';

vi.mock('../../../src/lib/soundEffects.js', () => ({
  SoundFX: {
    play: vi.fn(),
  },
}));

describe('useCrmBoardUrlParams — handleFunnelChange (SQ100-01)', () => {
  let currentParams: URLSearchParams;
  let setSearchParams: SetURLSearchParams;
  let clearSelection: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    currentParams = new URLSearchParams();
    clearSelection = vi.fn();
    setSearchParams = vi.fn((nextInit) => {
      if (typeof nextInit === 'function') {
        currentParams = new URLSearchParams(nextInit(currentParams));
      } else {
        currentParams = new URLSearchParams(nextInit as Record<string, string>);
      }
    }) as unknown as SetURLSearchParams;
  });

  it('preserva filtros existentes (owner, q, enrichment, temp), remove lead e seta funnel=Negocio', () => {
    currentParams = new URLSearchParams({
      owner: 'user-1',
      q: 'hospital',
      enrichment: 'enriched',
      temp: 'Quente',
      lead: 'lead-123',
    });

    const { result } = renderHook(() =>
      useCrmBoardUrlParams({
        setSearchParams,
        clearSelection,
      }),
    );

    act(() => {
      result.current.handleFunnelChange('Negocio');
    });

    expect(SoundFX.play).toHaveBeenCalledWith('navigate');
    expect(clearSelection).toHaveBeenCalledTimes(1);
    expect(setSearchParams).toHaveBeenCalledWith(expect.any(Function), { replace: true });
    expect(currentParams.get('funnel')).toBe('Negocio');
    expect(currentParams.get('owner')).toBe('user-1');
    expect(currentParams.get('q')).toBe('hospital');
    expect(currentParams.get('enrichment')).toBe('enriched');
    expect(currentParams.get('temp')).toBe('Quente');
    expect(currentParams.has('lead')).toBe(false);
  });

  it('ao voltar para Lead, remove funnel e lead mas preserva filtros ativos', () => {
    currentParams = new URLSearchParams({
      funnel: 'Negocio',
      owner: 'user-2',
      q: 'clinica',
      enrichment: 'pending',
      temp: 'Morno',
      lead: 'lead-456',
    });

    const { result } = renderHook(() =>
      useCrmBoardUrlParams({
        setSearchParams,
        clearSelection,
      }),
    );

    act(() => {
      result.current.handleFunnelChange('Lead');
    });

    expect(currentParams.has('funnel')).toBe(false);
    expect(currentParams.has('lead')).toBe(false);
    expect(currentParams.get('owner')).toBe('user-2');
    expect(currentParams.get('q')).toBe('clinica');
    expect(currentParams.get('enrichment')).toBe('pending');
    expect(currentParams.get('temp')).toBe('Morno');
  });

  it('não altera URL quando funnelProp está fixado', () => {
    currentParams = new URLSearchParams({ owner: 'user-1', lead: 'lead-999' });

    const { result } = renderHook(() =>
      useCrmBoardUrlParams({
        funnelProp: 'Lead',
        setSearchParams,
        clearSelection,
      }),
    );

    act(() => {
      result.current.handleFunnelChange('Negocio');
    });

    expect(setSearchParams).not.toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
    expect(currentParams.get('lead')).toBe('lead-999');
  });
});

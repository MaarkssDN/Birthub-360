import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'user-38', role: 'SDR' } }),
}));

import { useDashboardLayout } from './useDashboardLayout.js';

describe('useDashboardLayout comportamento', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('começa no template do papel SDR', () => {
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.role).toBe('SDR');
    expect(result.current.visibleKpis).toEqual([
      'leadsToday',
      'pendingActivities',
      'winRate',
      'totalCompanies',
    ]);
    expect(result.current.isCustomized).toBe(false);
  });

  it('toggleKpi respeita o teto de 4 removendo o mais antigo', () => {
    const { result } = renderHook(() => useDashboardLayout());
    act(() => result.current.toggleKpi('pipelineValue'));
    expect(result.current.visibleKpis).toEqual([
      'pendingActivities',
      'winRate',
      'totalCompanies',
      'pipelineValue',
    ]);
  });

  it('toggleKpi remove KPI já visível', () => {
    const { result } = renderHook(() => useDashboardLayout());
    act(() => result.current.toggleKpi('winRate'));
    expect(result.current.visibleKpis).not.toContain('winRate');
    expect(result.current.visibleKpis).toHaveLength(3);
  });

  it('saveLayout persiste por usuário/papel e reset volta ao template', () => {
    const { result } = renderHook(() => useDashboardLayout());
    act(() => result.current.saveLayout(['pipelineFunnel'], ['winRate']));
    expect(result.current.isCustomized).toBe(true);
    expect(localStorage.getItem('birthhub:dashboard-layout:user-38:SDR')).toContain(
      'pipelineFunnel',
    );

    act(() => result.current.resetToRoleTemplate());
    expect(result.current.isCustomized).toBe(false);
    expect(result.current.activeWidgets).toContain('realtimeCockpit');
    expect(localStorage.getItem('birthhub:dashboard-layout:user-38:SDR')).toBeNull();
  });

  it('toggleWidget remove e readiciona widget ativo', () => {
    const { result } = renderHook(() => useDashboardLayout());
    const first = result.current.activeWidgets[0];
    act(() => result.current.toggleWidget(first));
    expect(result.current.activeWidgets).not.toContain(first);
    act(() => result.current.toggleWidget(first));
    expect(result.current.activeWidgets).toContain(first);
  });

  it('layout salvo válido é restaurado', () => {
    localStorage.setItem(
      'birthhub:dashboard-layout:user-38:SDR',
      JSON.stringify({ activeWidgets: ['pipelineFunnel'], visibleKpis: ['winRate'] }),
    );
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.activeWidgets).toEqual(['pipelineFunnel']);
    expect(result.current.visibleKpis).toEqual(['winRate']);
  });

  it('layout salvo inválido cai no template sem quebrar', () => {
    localStorage.setItem('birthhub:dashboard-layout:user-38:SDR', '{quebrado');
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.isCustomized).toBe(false);
    expect(result.current.activeWidgets.length).toBeGreaterThan(1);
  });
});

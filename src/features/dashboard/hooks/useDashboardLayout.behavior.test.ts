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

  it('layout salvo inválido cai no template sem quebrar', () => {
    localStorage.setItem('birthhub:dashboard-layout:user-38:SDR', '{quebrado');
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.isCustomized).toBe(false);
    expect(result.current.activeWidgets.length).toBeGreaterThan(1);
  });
});

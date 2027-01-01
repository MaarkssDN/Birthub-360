import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import type { ResolvedFeatureFlag } from '@/features/feature-flags/featureFlags.api';

/**
 * Cobre a exibição somente leitura da origem do valor efetivo (2A+B1): o painel mostra de onde
 * veio o estado (kill-switch > override > rollout > default), o percentual configurado quando
 * ele não é a origem, e trava o switch sob kill-switch global. Percentual e kill-switch são
 * decisão de plataforma — nenhum controle deste painel os edita.
 */

const useFeatureFlagsMock = vi.fn();
vi.mock('@/hooks/useFeatureFlags.js', () => ({
  useFeatureFlags: () => useFeatureFlagsMock(),
}));
vi.mock('@/features/feature-flags/featureFlags.api.js', () => ({
  featureFlagsApi: { list: vi.fn(), setOverride: vi.fn(), clearOverride: vi.fn() },
}));
vi.mock('@/lib/toast.js', () => ({ toast: { error: vi.fn() } }));

import { FeatureFlagsPanel } from '@/features/feature-flags/components/FeatureFlagsPanel';

function flag(overrides: Partial<ResolvedFeatureFlag>): ResolvedFeatureFlag {
  return {
    key: 'flag_x',
    description: 'descrição',
    enabled: true,
    isOverridden: false,
    source: 'default',
    rolloutPercentage: null,
    ...overrides,
  };
}

function renderWith(flags: ResolvedFeatureFlag[]) {
  useFeatureFlagsMock.mockReturnValue({ flags, isLoading: false, refetch: vi.fn() });
  return render(<FeatureFlagsPanel />);
}

beforeEach(() => {
  useFeatureFlagsMock.mockReset();
});

afterEach(() => cleanup());

describe('FeatureFlagsPanel — origem do valor efetivo', () => {
  it('mostra padrão global e switch habilitado', () => {
    renderWith([flag({ key: 'flag_default', source: 'default' })]);

    expect(screen.getByText('Origem: padrão global')).toBeTruthy();
    const sw = screen.getByRole('switch', { name: 'Alternar flag_default' });
    expect((sw as HTMLButtonElement).disabled).toBe(false);
    expect(sw.getAttribute('aria-checked')).toBe('true');
  });

  it('mostra personalização da organização e o percentual configurado como somente leitura', () => {
    renderWith([
      flag({
        key: 'flag_override',
        source: 'override',
        isOverridden: true,
        rolloutPercentage: 25,
      }),
    ]);

    expect(screen.getByText('Origem: personalização desta organização')).toBeTruthy();
    expect(
      screen.getByText(/Rollout configurado: 25% das organizações \(somente leitura\)/),
    ).toBeTruthy();
  });

  it('mostra rollout percentual como origem, sem duplicar a linha de configurado', () => {
    renderWith([flag({ key: 'flag_rollout', source: 'rollout', rolloutPercentage: 10 })]);

    expect(screen.getByText('Origem: rollout percentual (10% das organizações)')).toBeTruthy();
    expect(screen.queryByText(/Rollout configurado/)).toBeNull();
  });

  it('sob kill-switch global mostra o aviso e trava o switch desligado', () => {
    renderWith([
      flag({ key: 'flag_kill', source: 'kill-switch', enabled: false, rolloutPercentage: 50 }),
    ]);

    expect(
      screen.getByText(
        'Kill-switch global ativo (emergência) — desligado para todas as organizações',
      ),
    ).toBeTruthy();
    const sw = screen.getByRole('switch', { name: 'Alternar flag_kill' });
    expect((sw as HTMLButtonElement).disabled).toBe(true);
    expect(sw.getAttribute('aria-checked')).toBe('false');
  });

  it('sem source (resposta antiga) não inventa rótulo de origem', () => {
    renderWith([flag({ key: 'flag_legada', source: undefined })]);

    expect(screen.queryByText(/Origem:/)).toBeNull();
    expect(screen.queryByText(/Kill-switch/)).toBeNull();
  });
});

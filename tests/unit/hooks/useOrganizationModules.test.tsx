/**
 * FIX-AUTH-34 (Nera 96, 19/12/2026): `useOrganizationModules` é a fonte
 * do `OnboardingGate` (envolve todo o AppLayout), do
 * `RequireProductModule` e do SetupWizard, e não tinha unitário próprio —
 * a FIX-AUTH-32 cobre a guarda com este hook mockado, não a regra
 * `configured && !onboardingCompleted`, o fail-open documentado em
 * loading/erro, o cache/dedupe em memória nem a atualização após mutação.
 * Se org antiga sem save (`configured: false`) fosse jogada no /setup, se
 * módulo desativado seguisse ativo pelo cache ou se a falha da API
 * bloqueasse a UI em vez de expor `error`, nenhum teste reprovaria.
 *
 * Só `api.get` mockado: fixa o comportamento do hook (inclusive a
 * tradução real de erro de `organizationModules.api`), não o backend de
 * módulos da organização nem HTTP real. O cache em memória do módulo
 * exige `vi.resetModules()` + import dinâmico por caso.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor, cleanup } from '@testing-library/react';
import type { OrganizationModulesView } from '@/features/onboarding/organizationModules.api';

const getMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  api: { get: getMock },
}));

afterEach(() => {
  cleanup();
  getMock.mockReset();
});

async function importHook() {
  vi.resetModules();
  return import('@/hooks/useOrganizationModules');
}

function view(overrides: Partial<OrganizationModulesView> = {}): OrganizationModulesView {
  return {
    configured: true,
    onboardingCompleted: false,
    onboardingCompletedAt: null,
    activeModules: ['crm', 'extra'],
    modules: [
      { key: 'core', label: 'Core', alwaysActive: true, active: false },
      { key: 'crm', label: 'CRM', alwaysActive: false, active: true },
      { key: 'voice', label: 'Voz', alwaysActive: false, active: false },
    ],
    ...overrides,
  };
}

describe('useOrganizationModules', () => {
  it('carregando: sem dado nem erro, sem pendência assumida e fail-open documentado', async () => {
    getMock.mockReturnValue(new Promise(() => {}));
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isPendingOnboarding).toBe(false);
    expect(result.current.isModuleActive('voice')).toBe(true);
    expect(getMock).toHaveBeenCalledWith('/api/organization-modules');
  });

  it('configurada com onboarding pendente: pendência e atividade por módulo fiéis', async () => {
    getMock.mockResolvedValue(view());
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isPendingOnboarding).toBe(true);
    expect(result.current.isModuleActive('core')).toBe(true); // alwaysActive vence active:false
    expect(result.current.isModuleActive('crm')).toBe(true);
    expect(result.current.isModuleActive('voice')).toBe(false);
    expect(result.current.isModuleActive('extra')).toBe(true); // fora de modules, vale activeModules
    expect(result.current.isModuleActive('desconhecido')).toBe(false);
  });

  it('org antiga sem save não é pendente e mantém todos os módulos ativos', async () => {
    getMock.mockResolvedValue(view({ configured: false, onboardingCompleted: false }));
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isPendingOnboarding).toBe(false);
    expect(result.current.isModuleActive('voice')).toBe(true);
    expect(result.current.isModuleActive('desconhecido')).toBe(true);
  });

  it('onboarding concluído encerra a pendência sem liberar módulo desativado', async () => {
    getMock.mockResolvedValue(
      view({ onboardingCompleted: true, onboardingCompletedAt: '2026-12-19T00:00:00.000Z' }),
    );
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isPendingOnboarding).toBe(false);
    expect(result.current.isModuleActive('voice')).toBe(false);
  });

  it('falha da API é fail-open, expõe erro traduzido e encerra o carregamento', async () => {
    getMock.mockRejectedValue(new Error('status 404 not found'));
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toContain('(404)');
    expect(result.current.isPendingOnboarding).toBe(false);
    expect(result.current.isModuleActive('voice')).toBe(true);
  });

  it('montagens concorrentes compartilham o GET e o cache serve a seguinte', async () => {
    let resolveGet!: (value: OrganizationModulesView) => void;
    getMock.mockReturnValue(
      new Promise((resolve) => {
        resolveGet = resolve;
      }),
    );
    const { useOrganizationModules } = await importHook();
    const first = renderHook(() => useOrganizationModules());
    const second = renderHook(() => useOrganizationModules());
    expect(getMock).toHaveBeenCalledTimes(1);
    resolveGet(view());
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(second.result.current.isPendingOnboarding).toBe(true);
    first.unmount();
    second.unmount();

    const third = renderHook(() => useOrganizationModules());
    expect(third.result.current.isLoading).toBe(false);
    expect(third.result.current.isPendingOnboarding).toBe(true);
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('reload invalida o cache, refaz o GET e reflete módulo desativado', async () => {
    getMock.mockResolvedValueOnce(view());
    const { useOrganizationModules } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isModuleActive('crm')).toBe(true);

    getMock.mockResolvedValueOnce(
      view({
        activeModules: [],
        modules: [{ key: 'crm', label: 'CRM', alwaysActive: false, active: false }],
      }),
    );
    act(() => result.current.reload());
    expect(result.current.isLoading).toBe(true);
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isModuleActive('crm')).toBe(false);
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it('setOrganizationModulesCache atualiza quem está montado e limpa o erro', async () => {
    getMock.mockRejectedValue(new Error('status 403 forbidden'));
    const { useOrganizationModules, setOrganizationModulesCache } = await importHook();
    const { result } = renderHook(() => useOrganizationModules());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toContain('administradores');

    // SetupWizard salva e publica a view nova sem novo GET.
    act(() => setOrganizationModulesCache(view({ onboardingCompleted: true })));
    expect(result.current.error).toBeNull();
    expect(result.current.isPendingOnboarding).toBe(false);
    expect(result.current.isModuleActive('voice')).toBe(false);
    expect(getMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * FIX-AUTH-33 (Nera 96, 19/12/2026): `useModuleAccess`/`useHasModuleAccess`
 * são a fonte da guarda de concessão por módulo (RequireModuleAccess,
 * Sidebar, ExecutiveHeader) e não tinham unitário próprio — a FIX-AUTH-31
 * cobre a guarda, não o cache em memória, o dedupe de requisição em voo, a
 * invalidação após alteração de concessão nem o fallback de carregamento.
 * Se o cache servisse concessão revogada, se cada montagem refizesse o GET
 * ou se o carregamento liberasse por padrão, nenhum teste reprovaria.
 *
 * Só `moduleAccessApi.me` mockado: fixa o comportamento do hook, não o
 * backend de concessão nem HTTP real. O cache em memória do módulo exige
 * `vi.resetModules()` + import dinâmico por caso.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';

const meMock = vi.hoisted(() => vi.fn());
vi.mock('@/features/module-access/moduleAccess.api', () => ({
  moduleAccessApi: { me: meMock },
}));

afterEach(() => {
  cleanup();
  meMock.mockReset();
});

async function importHook() {
  vi.resetModules();
  return import('@/hooks/useModuleAccess');
}

describe('useModuleAccess', () => {
  it('carregando é fail-closed: sem concessão assumida e fallback padrão false', async () => {
    meMock.mockReturnValue(new Promise(() => {}));
    const { useModuleAccess, useHasModuleAccess } = await importHook();
    const { result } = renderHook(() => ({
      access: useModuleAccess(),
      has: useHasModuleAccess('social-selling'),
    }));
    expect(result.current.access).toEqual({ grantedModules: [], isLoading: true });
    expect(result.current.has).toBe(false);
  });

  it('fallback explícito vale só enquanto carrega, nunca depois da resposta', async () => {
    let resolveMe!: (value: { grantedModules: string[] }) => void;
    meMock.mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      }),
    );
    const { useHasModuleAccess } = await importHook();
    const { result } = renderHook(() => useHasModuleAccess('social-selling', true));
    expect(result.current).toBe(true);
    resolveMe({ grantedModules: [] });
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('falha ao buscar a concessão é fail-closed e encerra o carregamento', async () => {
    meMock.mockRejectedValue(new Error('rede indisponível'));
    const { useModuleAccess, useHasModuleAccess } = await importHook();
    const { result } = renderHook(() => ({
      access: useModuleAccess(),
      has: useHasModuleAccess('social-selling'),
    }));
    await waitFor(() => expect(result.current.access.isLoading).toBe(false));
    expect(result.current.access.grantedModules).toEqual([]);
    expect(result.current.has).toBe(false);
  });

  it('montagens concorrentes compartilham uma única requisição em voo', async () => {
    let resolveMe!: (value: { grantedModules: string[] }) => void;
    meMock.mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      }),
    );
    const { useModuleAccess } = await importHook();
    const first = renderHook(() => useModuleAccess());
    const second = renderHook(() => useModuleAccess());
    expect(meMock).toHaveBeenCalledTimes(1);
    resolveMe({ grantedModules: ['social-selling'] });
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(first.result.current.grantedModules).toEqual(['social-selling']);
    expect(second.result.current.grantedModules).toEqual(['social-selling']);
    expect(meMock).toHaveBeenCalledTimes(1);
  });

  it('cache serve a montagem seguinte sem novo GET, inclusive concessão vazia', async () => {
    meMock.mockResolvedValue({ grantedModules: [] });
    const { useModuleAccess } = await importHook();
    const first = renderHook(() => useModuleAccess());
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    first.unmount();

    const second = renderHook(() => useModuleAccess());
    expect(second.result.current).toEqual({ grantedModules: [], isLoading: false });
    expect(meMock).toHaveBeenCalledTimes(1);
  });

  it('invalidar o cache força novo GET e reflete a concessão revogada', async () => {
    meMock.mockResolvedValueOnce({ grantedModules: ['social-selling'] });
    const { useModuleAccess, useHasModuleAccess, invalidateModuleAccessCache } =
      await importHook();
    const first = renderHook(() => useHasModuleAccess('social-selling'));
    await waitFor(() => expect(first.result.current).toBe(true));
    first.unmount();

    // ADMIN revoga no painel: sem invalidar, o cache seguiria concedendo.
    meMock.mockResolvedValueOnce({ grantedModules: [] });
    invalidateModuleAccessCache();
    const second = renderHook(() => ({
      access: useModuleAccess(),
      has: useHasModuleAccess('social-selling'),
    }));
    expect(second.result.current.access.isLoading).toBe(true);
    expect(second.result.current.has).toBe(false);
    await waitFor(() => expect(second.result.current.access.isLoading).toBe(false));
    expect(second.result.current.access.grantedModules).toEqual([]);
    expect(second.result.current.has).toBe(false);
    expect(meMock).toHaveBeenCalledTimes(2);
  });
});

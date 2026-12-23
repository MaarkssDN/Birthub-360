/**
 * Regressão EXP-03 (handoff onda-forense-20261020/00-para-09-forense):
 * o logout deve expurgar a fila offline criptografada antes do redirect,
 * impedindo que dados de um usuário persistam no dispositivo para o próximo.
 *
 * Este arquivo cobre o WIRED do logout (AuthContext -> offlineSyncService.clearQueue).
 * A prova de que clearQueue remove as chaves `birthhub_offline_sync_queue_v1` e
 * `birthhub_offline_id_mappings_v1` do storage criptografado está em
 * src/features/mobile/__tests__/offlineLogoutPurge.test.ts.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clearQueueMock = vi.fn().mockResolvedValue(undefined);
const purgeAllMock = vi.fn().mockResolvedValue(undefined);
const signOutMock = vi.fn().mockResolvedValue({});
const scrubMock = vi.fn();

vi.mock('../../lib/auth-client.js', () => ({
  authClient: {
    useSession: () => ({
      data: {
        user: {
          id: 'user_1',
          name: 'Usuário Um',
          email: 'um@birthhub360.com',
          role: 'ADMIN',
        },
      },
      isPending: false,
    }),
    signOut: (...args: unknown[]) => signOutMock(...args),
  },
}));

vi.mock('../../features/mobile/offlineSync.service.js', () => ({
  offlineSyncService: {
    clearQueue: (...args: unknown[]) => clearQueueMock(...args),
  },
}));

vi.mock('../../mobile/security/storage.js', () => ({
  mobileTokenStorage: {
    scrubInsecureLocalStorage: (...args: unknown[]) => scrubMock(...args),
    purgeAll: (...args: unknown[]) => purgeAllMock(...args),
  },
}));

import { AuthProvider, useAuth } from '../AuthContext.js';

const originalLocation = window.location;
let hrefSet: string[];
let eventOrder: string[];

function LogoutButton() {
  const { logout } = useAuth();
  return <button onClick={() => void logout()}>sair</button>;
}

beforeEach(() => {
  // mockReset (não só mockClear): implementações pendentes/rejeitadas de um
  // teste não podem vazar para o próximo.
  clearQueueMock.mockReset();
  clearQueueMock.mockResolvedValue(undefined);
  purgeAllMock.mockReset();
  purgeAllMock.mockResolvedValue(undefined);
  signOutMock.mockReset();
  signOutMock.mockResolvedValue({});
  scrubMock.mockReset();
  hrefSet = [];
  eventOrder = [];
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      ...originalLocation,
      get href() {
        return hrefSet.at(-1) ?? 'http://localhost/';
      },
      set href(v: string) {
        hrefSet.push(v);
        eventOrder.push('redirect');
      },
    },
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  vi.clearAllMocks();
});

describe('AuthContext.logout — expurgo da fila offline (EXP-03)', () => {
  it('chama offlineSyncService.clearQueue() antes do redirect para /login', async () => {
    clearQueueMock.mockImplementation(async () => {
      eventOrder.push('clearQueue');
    });

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));

    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(clearQueueMock).toHaveBeenCalledTimes(1);
    // Expurgo deve ocorrer ANTES do redirect — senão a navegação pode abortar a limpeza.
    expect(eventOrder.indexOf('clearQueue')).toBeLessThan(eventOrder.indexOf('redirect'));
  });

  it('redireciona para /login mesmo se clearQueue nunca resolver (timeout de 3s — ressalva 24)', async () => {
    // Simula o cenário apontado pelo Agente 24: `clearQueue()` trava em
    // `await this.ready` (IndexedDB/crypto indisponível). O logout NÃO pode
    // ficar pendurado — o redirect deve ocorrer após o timeout interno.
    clearQueueMock.mockImplementation(() => new Promise<void>(() => {}));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    // Timeout interno é 3000ms; margem para o waitFor.
    await waitFor(() => expect(hrefSet).toContain('/login'), { timeout: 8000 });
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Expurgo da fila offline excedeu 3s'),
    );
    warnSpy.mockRestore();
  }, 60000);

  it('chama mobileTokenStorage.purgeAll() antes do redirect (H80: purgeAll sem chamador)', async () => {
    purgeAllMock.mockImplementation(async () => {
      eventOrder.push('purgeAll');
    });

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));

    expect(purgeAllMock).toHaveBeenCalledTimes(1);
    expect(eventOrder.indexOf('purgeAll')).toBeLessThan(eventOrder.indexOf('redirect'));
  });

  it('ainda redireciona para /login se purgeAll falhar (best-effort)', async () => {
    purgeAllMock.mockRejectedValue(new Error('backend falhou'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));
    expect(errorSpy).toHaveBeenCalledWith(
      'Erro ao purgar credenciais mobile no logout:',
      expect.any(Error),
    );
    errorSpy.mockRestore();
  });

  it('ainda redireciona para /login se clearQueue falhar (best-effort)', async () => {
    clearQueueMock.mockRejectedValue(new Error('storage indisponível'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  // FIX-AUTH-45: os demais ramos do finally do logout não eram exercitados —
  // falha do signOut, limpeza do CacheStorage e purge de credenciais legadas
  // (PEND-186) podiam cair sem nenhum teste reprovar.
  it('falha do signOut não trava purge nem redirect (finally)', async () => {
    signOutMock.mockRejectedValue(new Error('rede indisponível'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));
    expect(errorSpy).toHaveBeenCalledWith(
      'Erro ao encerrar sessão:',
      expect.any(Error),
    );
    expect(scrubMock).toHaveBeenCalledTimes(1);
    expect(clearQueueMock).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('apaga todos os caches do CacheStorage antes do redirect', async () => {
    const deleteMock = vi.fn(async (key: string) => {
      eventOrder.push(`cache:${key}`);
      return true;
    });
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: { keys: async () => ['app-v1', 'api-v2'], delete: deleteMock },
    });

    try {
      render(
        <AuthProvider>
          <LogoutButton />
        </AuthProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'sair' }));

      await waitFor(() => expect(hrefSet).toContain('/login'));
      expect(deleteMock).toHaveBeenCalledTimes(2);
      expect(deleteMock).toHaveBeenCalledWith('app-v1');
      expect(deleteMock).toHaveBeenCalledWith('api-v2');
      expect(eventOrder.indexOf('cache:api-v2')).toBeLessThan(
        eventOrder.indexOf('redirect'),
      );
    } finally {
      Object.defineProperty(window, 'caches', { configurable: true, value: undefined });
    }
  });

  it('falha do purge de credenciais legadas não trava expurgo nem redirect', async () => {
    scrubMock.mockImplementation(() => {
      throw new Error('storage bloqueado');
    });

    render(
      <AuthProvider>
        <LogoutButton />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'sair' }));

    await waitFor(() => expect(hrefSet).toContain('/login'));
    expect(scrubMock).toHaveBeenCalledTimes(1);
    expect(clearQueueMock).toHaveBeenCalledTimes(1);
  });
});

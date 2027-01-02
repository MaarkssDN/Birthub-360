import { describe, expect, it, vi } from 'vitest';

const { nativeHandlers } = vi.hoisted(() => ({
  nativeHandlers: new Map<string, (arg: never) => void>(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
}));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    checkPermissions: vi.fn(async () => ({ receive: 'granted' })),
    requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
    register: vi.fn(async () => {
      nativeHandlers.get('registration')?.({ value: 'token-nativo' } as never);
    }),
    addListener: vi.fn(async (event: string, handler: (arg: never) => void) => {
      nativeHandlers.set(event, handler);
      return {};
    }),
  },
}));
vi.mock('../pushDevices.api.js', () => ({
  pushDevicesApi: {
    register: vi.fn(async () => ({})),
    unregister: vi.fn(async () => undefined),
  },
}));

import {
  initNativePushRegistration,
  initPushRegistration,
  type PushPluginAdapter,
  type PushRegistrationDeps,
  pushActionRoute,
  unregisterNativePushDevice,
  unregisterPushDevice,
} from '../pushRegistration.js';

function makeDeps(overrides: Partial<PushPluginAdapter> = {}) {
  const handlers = new Map<string, (arg: never) => void>();
  const plugin: PushPluginAdapter = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    checkPermissions: vi.fn(async () => ({ receive: 'prompt' })),
    requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
    register: vi.fn(async () => {
      handlers.get('registration')?.({ value: 'token-novo' } as never);
    }),
    addListener: vi.fn(async (event: string, handler: (arg: never) => void) => {
      handlers.set(event, handler);
      return {};
    }) as PushPluginAdapter['addListener'],
    ...overrides,
  };
  const store = new Map<string, string>();
  const deps: PushRegistrationDeps = {
    plugin,
    api: {
      register: vi.fn(async () => ({}) as never),
      unregister: vi.fn(async () => undefined),
    },
    storage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    },
    navigate: vi.fn(),
  };
  return { deps, plugin, handlers, store };
}

describe('initPushRegistration (OP-005)', () => {
  it('web/não-nativo: unsupported, sem pedir permissão nem registrar', async () => {
    const { deps, plugin } = makeDeps({ isNativePlatform: () => false, getPlatform: () => 'web' });
    await expect(initPushRegistration(deps)).resolves.toEqual({
      status: 'unsupported',
      platform: null,
    });
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('permissão negada: não registra no FCM nem chama a API', async () => {
    const { deps, plugin } = makeDeps({
      requestPermissions: vi.fn(async () => ({ receive: 'denied' })),
    });
    await expect(initPushRegistration(deps)).resolves.toEqual({
      status: 'permission_denied',
      platform: 'android',
    });
    expect(plugin.register).not.toHaveBeenCalled();
    expect(deps.api.register).not.toHaveBeenCalled();
  });

  it('concedida: registra token real na API e guarda para rotação/logout', async () => {
    const { deps, store } = makeDeps();
    await expect(initPushRegistration(deps)).resolves.toEqual({
      status: 'registered',
      platform: 'android',
    });
    expect(deps.api.register).toHaveBeenCalledWith({ platform: 'android', token: 'token-novo' });
    expect([...store.values()]).toEqual(['token-novo']);
  });

  it('rotação: token anterior vai como previousToken', async () => {
    const { deps, store } = makeDeps();
    store.set('birthhub360:push-device-token', 'token-velho');
    await initPushRegistration(deps);
    expect(deps.api.register).toHaveBeenCalledWith({
      platform: 'android',
      token: 'token-novo',
      previousToken: 'token-velho',
    });
  });

  it('erro de registro nativo (sem google-services.json): registration_error, sem token inventado', async () => {
    const { deps } = makeDeps({
      register: vi.fn(async () => {
        throw new Error('FirebaseApp not initialized');
      }),
    });
    await expect(initPushRegistration(deps)).resolves.toEqual({
      status: 'registration_error',
      platform: 'android',
    });
    expect(deps.api.register).not.toHaveBeenCalled();
  });

  it('falha da API ao gravar token: registration_error e não guarda token', async () => {
    const { deps, store } = makeDeps();
    deps.api.register = vi.fn(async () => {
      throw new Error('500');
    });
    await expect(initPushRegistration(deps)).resolves.toMatchObject({
      status: 'registration_error',
    });
    expect(store.size).toBe(0);
  });

  it('listener instalado com atraso na bridge: evento rapido nao se perde (Zico 89)', async () => {
    const handlers = new Map<string, (arg: never) => void>();
    const { deps } = makeDeps({
      addListener: vi.fn(async (event: string, handler: (arg: never) => void) => {
        await new Promise((r) => setTimeout(r, event === 'registration' ? 30 : 1));
        handlers.set(event, handler);
        return {};
      }) as PushPluginAdapter['addListener'],
      register: vi.fn(async () => {
        handlers.get('registration')?.({ value: 'token-rapido' } as never);
      }),
    });
    await expect(initPushRegistration(deps)).resolves.toEqual({
      status: 'registered',
      platform: 'android',
    });
    expect(deps.api.register).toHaveBeenCalledWith({
      platform: 'android',
      token: 'token-rapido',
    });
  });

  it('sem evento nativo: registration_error por timeout, sem pendurar (Zico 89)', async () => {
    vi.useFakeTimers();
    try {
      const { deps } = makeDeps({ register: vi.fn(async () => undefined) });
      const pending = initPushRegistration(deps);
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(pending).resolves.toEqual({
        status: 'registration_error',
        platform: 'android',
      });
      expect(deps.api.register).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('pushActionRoute / unregisterPushDevice', () => {
  it('deep link válido vira rota interna; host estranho e ausência caem no hub', () => {
    expect(pushActionRoute({ deepLink: 'birthhub360://crm?lead=abc' })).toBe('/app/crm?lead=abc');
    expect(pushActionRoute({ deepLink: 'https://evil.example/app/crm' })).toBe('/app');
    expect(pushActionRoute(undefined)).toBe('/app');
    expect(pushActionRoute({ deepLink: 42 })).toBe('/app');
  });

  it('logout desregistra o token guardado e limpa o storage', async () => {
    const { deps, store } = makeDeps();
    store.set('birthhub360:push-device-token', 'token-novo');
    await expect(unregisterPushDevice(deps)).resolves.toBe(true);
    expect(deps.api.unregister).toHaveBeenCalledWith('token-novo');
    expect(store.size).toBe(0);
    await expect(unregisterPushDevice(deps)).resolves.toBe(false);
  });
});

describe('entrada nativa + ação do push (OP-005)', () => {
  it('toque no push navega pela rota interna validada', async () => {
    const { deps, handlers } = makeDeps();
    await initPushRegistration(deps);
    handlers.get('pushNotificationActionPerformed')?.({
      notification: { data: { deepLink: 'birthhub360://crm?lead=abc' } },
    } as never);
    expect(deps.navigate).toHaveBeenCalledWith('/app/crm?lead=abc');
  });

  it('unregister com falha da API devolve false e mantém o token guardado', async () => {
    const { deps, store } = makeDeps();
    store.set('birthhub360:push-device-token', 'token-novo');
    deps.api.unregister = vi.fn(async () => {
      throw new Error('500');
    });
    await expect(unregisterPushDevice(deps)).resolves.toBe(false);
    expect(store.size).toBe(1);
  });

  it('initNativePushRegistration liga plugin real mockado e registra o token', async () => {
    window.localStorage.clear();
    await expect(initNativePushRegistration()).resolves.toEqual({
      status: 'registered',
      platform: 'android',
    });
    expect(window.localStorage.getItem('birthhub360:push-device-token')).toBe('token-nativo');
    await expect(unregisterNativePushDevice()).resolves.toBe(true);
    expect(window.localStorage.getItem('birthhub360:push-device-token')).toBeNull();
  });
});

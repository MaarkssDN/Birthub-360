import { describe, expect, it, vi } from 'vitest';
import {
  initPushRegistration,
  type PushPluginAdapter,
  type PushRegistrationDeps,
  pushActionRoute,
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

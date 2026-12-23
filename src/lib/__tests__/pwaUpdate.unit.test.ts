import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SW_UPDATE_CHECK_MS,
  type SwCheckEnv,
  scheduleSwUpdateChecks,
  swUpdate,
} from '../pwaUpdate.js';

describe('swUpdate estado', () => {
  beforeEach(() => swUpdate.resetForTest());

  it('onNeedRefresh emite e updateNow aplica com reload', async () => {
    const seen: string[] = [];
    swUpdate.subscribe((s) => seen.push(s));
    const apply = vi.fn(async () => undefined);
    swUpdate.setApplyUpdate(apply);
    swUpdate.onNeedRefresh();
    expect(swUpdate.getState()).toBe('need-refresh');
    await swUpdate.updateNow();
    expect(apply).toHaveBeenCalledWith(true);
    expect(seen).toEqual(['need-refresh']);
  });

  it('offline-ready só a partir de idle; dismiss dispensa', () => {
    swUpdate.onOfflineReady();
    expect(swUpdate.getState()).toBe('offline-ready');
    swUpdate.dismiss();
    expect(swUpdate.getState()).toBe('dismissed');
    swUpdate.onOfflineReady();
    expect(swUpdate.getState()).toBe('dismissed');
    // Novo need-refresh reabre mesmo após dispensar.
    swUpdate.onNeedRefresh();
    expect(swUpdate.getState()).toBe('need-refresh');
  });
});

describe('scheduleSwUpdateChecks', () => {
  function fakeEnv(over: Partial<SwCheckEnv> = {}) {
    const listeners = new Map<string, () => void>();
    let intervalFn: (() => void) | null = null;
    let intervalMs = 0;
    const env: SwCheckEnv = {
      setInterval: (fn, ms) => {
        intervalFn = fn;
        intervalMs = ms;
        return 1;
      },
      clearInterval: vi.fn(),
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
      isVisible: () => true,
      isOnline: () => true,
      ...over,
    };
    return { env, listeners, tick: () => intervalFn?.(), getMs: () => intervalMs };
  }

  it('agenda 60min, checa no intervalo/foco/visível e limpa', () => {
    const update = vi.fn(async () => undefined);
    const { env, listeners, tick, getMs } = fakeEnv();
    const cleanup = scheduleSwUpdateChecks({ update }, env);
    expect(getMs()).toBe(SW_UPDATE_CHECK_MS);
    tick();
    listeners.get('focus')?.();
    listeners.get('visibilitychange')?.();
    expect(update).toHaveBeenCalledTimes(3);
    cleanup();
    expect(env.clearInterval).toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it('não checa offline nem oculta; falha de update não propaga', async () => {
    const update = vi.fn(async () => {
      throw new Error('rede');
    });
    const off = fakeEnv({ isOnline: () => false });
    scheduleSwUpdateChecks({ update }, off.env);
    off.tick();
    expect(update).not.toHaveBeenCalled();

    const hidden = fakeEnv({ isVisible: () => false });
    scheduleSwUpdateChecks({ update }, hidden.env);
    hidden.tick();
    hidden.listeners.get('visibilitychange')?.();
    expect(update).not.toHaveBeenCalled();

    const ok = fakeEnv();
    scheduleSwUpdateChecks({ update }, ok.env);
    expect(() => ok.tick()).not.toThrow();
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);
  });
});

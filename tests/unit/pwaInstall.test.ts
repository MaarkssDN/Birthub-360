import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dismissPwaInstall,
  getPwaInstallState,
  initPwaInstall,
  INSTALL_DISMISS_COOLDOWN_MS,
  INSTALL_DISMISS_KEY,
  promptPwaInstall,
  resetPwaInstallForTests,
} from '../../src/lib/pwaInstall.js';

function fakeWindow({ standalone = false, stored = null as string | null } = {}) {
  const target = new EventTarget();
  const storage = new Map<string, string>();
  if (stored) storage.set(INSTALL_DISMISS_KEY, stored);
  const win = Object.assign(target, {
    matchMedia: (query: string) => ({ matches: standalone && query.includes('standalone') }),
    navigator: { standalone },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    },
  });
  return { win: win as never, target, storage };
}

function installEvent(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string; platform: string }>;
  };
  event.prompt = vi.fn(async () => {});
  event.userChoice = Promise.resolve({ outcome, platform: 'web' });
  return event;
}

beforeEach(() => resetPwaInstallForTests());

describe('pwaInstall (id4279)', () => {
  it('captura beforeinstallprompt com preventDefault e expõe canInstall', () => {
    const { win, target } = fakeWindow();
    initPwaInstall(win);
    const event = installEvent('accepted');
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getPwaInstallState()).toMatchObject({ canInstall: true, installed: false });
  });

  it('prompt consome o evento uma única vez e marca instalado no aceite', async () => {
    const { win, target } = fakeWindow();
    initPwaInstall(win);
    const event = installEvent('accepted');
    target.dispatchEvent(event);
    await expect(promptPwaInstall()).resolves.toBe('accepted');
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(getPwaInstallState()).toMatchObject({ canInstall: false, installed: true });
    await expect(promptPwaInstall()).resolves.toBe('unavailable');
  });

  it('standalone não oferece instalação', () => {
    const { win, target } = fakeWindow({ standalone: true });
    initPwaInstall(win);
    target.dispatchEvent(installEvent('accepted'));
    expect(getPwaInstallState()).toMatchObject({ canInstall: false, installed: true });
  });

  it('appinstalled limpa o prompt diferido', () => {
    const { win, target } = fakeWindow();
    initPwaInstall(win);
    target.dispatchEvent(installEvent('dismissed'));
    target.dispatchEvent(new Event('appinstalled'));
    expect(getPwaInstallState()).toMatchObject({ canInstall: false, installed: true });
  });

  it('dispensa grava cooldown persistido e expira', () => {
    const { win, storage } = fakeWindow();
    initPwaInstall(win);
    const now = 1_700_000_000_000;
    dismissPwaInstall(
      { setItem: (k, v) => storage.set(k, v) },
      now,
    );
    expect(storage.get(INSTALL_DISMISS_KEY)).toBe(String(now));
    expect(getPwaInstallState(now + 1000).dismissed).toBe(true);
    expect(getPwaInstallState(now + INSTALL_DISMISS_COOLDOWN_MS + 1).dismissed).toBe(false);
  });
});

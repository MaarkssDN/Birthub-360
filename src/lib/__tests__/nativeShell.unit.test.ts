import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  isPluginAvailable: vi.fn(() => true),
  setStyle: vi.fn(async () => undefined),
  setBackgroundColor: vi.fn(async () => undefined),
  setOverlaysWebView: vi.fn(async () => undefined),
  hide: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mocks.isNativePlatform(),
    isPluginAvailable: () => mocks.isPluginAvailable(),
  },
}));
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setStyle: mocks.setStyle,
    setBackgroundColor: mocks.setBackgroundColor,
    setOverlaysWebView: mocks.setOverlaysWebView,
  },
  Style: { Light: 'LIGHT', Dark: 'DARK' },
}));
vi.mock('@capacitor/splash-screen', () => ({
  SplashScreen: { hide: mocks.hide },
}));

import { initNativeShell, resetNativeShellForTests } from '../nativeShell.js';

describe('initNativeShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNativeShellForTests();
    mocks.isNativePlatform.mockReturnValue(false);
    mocks.isPluginAvailable.mockReturnValue(true);
  });

  it('na web é no-op e não chama plugin nenhum', async () => {
    await initNativeShell();
    expect(mocks.setStyle).not.toHaveBeenCalled();
    expect(mocks.hide).not.toHaveBeenCalled();
  });

  it('no nativo aplica StatusBar Obsidian e esconde o splash', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    await initNativeShell();
    expect(mocks.setStyle).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(mocks.setBackgroundColor).toHaveBeenCalledWith({ color: '#0B132B' });
    expect(mocks.setOverlaysWebView).toHaveBeenCalledWith({ overlay: false });
    expect(mocks.hide).toHaveBeenCalledTimes(1);
  });

  it('plugin ausente na bridge não quebra o boot', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.isPluginAvailable.mockReturnValue(false);
    await expect(initNativeShell()).resolves.toBeUndefined();
    expect(mocks.hide).not.toHaveBeenCalled();
  });

  it('falha de bridge é contida e segunda chamada não repete', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.setStyle.mockRejectedValueOnce(new Error('bridge'));
    await expect(initNativeShell()).resolves.toBeUndefined();
    await initNativeShell();
    expect(mocks.hide).toHaveBeenCalledTimes(1);
  });
});

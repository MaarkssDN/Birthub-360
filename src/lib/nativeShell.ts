import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { clientLogger } from './clientLogger.js';

// FIX-CAPACITOR-6-20261216 — bridges SplashScreen/StatusBar com uso real.
// Os plugins estavam instalados/registrados nas duas plataformas, mas nenhum
// código JS os chamava: a aparência dependia só do config estático e o splash
// sumia por timer (launchAutoHide) mesmo com a origem remota ainda carregando.
// initNativeShell() é chamado no bootstrap (main.tsx): aplica a barra de
// status da identidade Obsidian e esconde o splash quando o JS já pintou.
// Fora do app nativo (web) ou com plugin ausente na bridge, é no-op — nunca
// pode quebrar o boot da aplicação web servida pela server.url.

export const NATIVE_SHELL_BACKGROUND = '#0B132B';

let initialized = false;

export async function initNativeShell(): Promise<void> {
  if (initialized) return;
  initialized = true;
  if (!Capacitor.isNativePlatform()) return;

  if (Capacitor.isPluginAvailable('StatusBar')) {
    try {
      // Style.Light = conteúdo claro sobre barra escura (nomenclatura Capacitor),
      // mesmo valor declarado em capacitor.config.ts.
      await StatusBar.setStyle({ style: Style.Light });
      await StatusBar.setBackgroundColor({ color: NATIVE_SHELL_BACKGROUND });
      await StatusBar.setOverlaysWebView({ overlay: false });
    } catch (err) {
      clientLogger.error({ err }, 'Falha ao aplicar StatusBar nativa');
    }
  }

  if (Capacitor.isPluginAvailable('SplashScreen')) {
    try {
      await SplashScreen.hide();
    } catch (err) {
      clientLogger.error({ err }, 'Falha ao esconder SplashScreen nativa');
    }
  }
}

/** Só para teste: permite reexecutar o bootstrap entre casos. */
export function resetNativeShellForTests(): void {
  initialized = false;
}

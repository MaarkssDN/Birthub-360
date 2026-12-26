/// <reference types="vite-plugin-pwa/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.js';
import { initPostHogClient } from './lib/analytics/posthog-client.js';
import { initSentry } from './lib/monitoring/sentry.js';
import { initNativeShell } from './lib/nativeShell.js';
import { initPwaInstall } from './lib/pwaInstall.js';
import { mobileTokenStorage } from './mobile/security/storage.js';

// Captura cedo do beforeinstallprompt (id4279): antes das rotas lazy,
// para não perder o evento único do navegador.
initPwaInstall();
initSentry(false);
initPostHogClient();
// App nativo: StatusBar Obsidian + splash escondido quando o JS pintou
// (no-op na web). Não aguardar: boot não pode travar numa bridge lenta.
void initNativeShell();

// PEND-186 (Agente 88): remove no bootstrap qualquer credencial legada em texto claro
// deixada no localStorage por builds antigos do app ('token', 'jwt', 'authToken', ...).
// Hoje nada escreve essas chaves (auth = cookie better-auth), mas uma chave residual
// de sessão anterior continuaria legível pelo WebView sem este purge.
mobileTokenStorage.scrubInsecureLocalStorage();

import './styles/globals.css';
import './styles/official-identity.css';
import './styles/aurora-glass.css';
import { registerSW } from 'virtual:pwa-register';
import { scheduleSwUpdateChecks, swUpdate } from './lib/pwaUpdate.js';

if (import.meta.env.PROD) {
  // registerType 'prompt' (vite.config): nova versão não recarrega sozinha;
  // o SwUpdateBanner oferece atualizar. Checagem periódica + ao focar.
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh: () => swUpdate.onNeedRefresh(),
    onOfflineReady: () => swUpdate.onOfflineReady(),
    onRegisterError: (error) => {
      console.error('[pwa] falha ao registrar service worker', error);
    },
    onRegisteredSW: (_swUrl, registration) => {
      if (!registration) return;
      scheduleSwUpdateChecks(registration, {
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id as number),
        addEventListener: (type, fn) => {
          (type === 'focus' ? window : document).addEventListener(type, fn);
        },
        removeEventListener: (type, fn) => {
          (type === 'focus' ? window : document).removeEventListener(type, fn);
        },
        isVisible: () => document.visibilityState === 'visible',
        isOnline: () => navigator.onLine,
      });
    },
  });
  swUpdate.setApplyUpdate(updateSW);
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister();
    }
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento #root não encontrado em index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

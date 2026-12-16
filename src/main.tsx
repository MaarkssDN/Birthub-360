/// <reference types="vite-plugin-pwa/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.js';
import { initPostHogClient } from './lib/analytics/posthog-client.js';
import { initSentry } from './lib/monitoring/sentry.js';
import { initNativeShell } from './lib/nativeShell.js';
import { mobileTokenStorage } from './mobile/security/storage.js';

initSentry(false);
initPostHogClient();

// PEND-186 (Agente 88): remove no bootstrap qualquer credencial legada em texto claro
// deixada no localStorage por builds antigos do app ('token', 'jwt', 'authToken', ...).
// Hoje nada escreve essas chaves (auth = cookie better-auth), mas uma chave residual
// de sessão anterior continuaria legível pelo WebView sem este purge.
mobileTokenStorage.scrubInsecureLocalStorage();

import './styles/globals.css';
import './styles/official-identity.css';
import './styles/aurora-glass.css';
import { registerSW } from 'virtual:pwa-register';

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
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

// App nativo: StatusBar Obsidian + splash escondido só DEPOIS do primeiro
// frame pintado (antes, hide() no bootstrap revelava tela em branco enquanto
// o React ainda montava). No-op na web; não aguardar bridge lenta.
requestAnimationFrame(() => {
  void initNativeShell();
});

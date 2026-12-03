/// <reference types="vite-plugin-pwa/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.js';
import { initSentry } from './lib/monitoring/sentry.js';
import { initPostHogClient } from './lib/analytics/posthog-client.js';

initSentry(false);
initPostHogClient();

// Aurora Glass v3.2 — fallback de baixo desempenho: html[data-perf="low"]
// desliga o blur das superfícies de vidro (aurora-glass.css). Heurística
// conservadora: CPU muito fraca, CPU+RAM fracas ou modo economia de dados.
try {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const cores = nav.hardwareConcurrency ?? 8;
  const mem = nav.deviceMemory ?? 8;
  if (cores <= 2 || (cores <= 4 && mem <= 4) || nav.connection?.saveData === true) {
    document.documentElement.dataset.perf = 'low';
  }
} catch {
  // Heurística best-effort — nunca bloquear a renderização.
}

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

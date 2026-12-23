import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  dismissPwaInstall,
  getPwaInstallState,
  promptPwaInstall,
  subscribePwaInstall,
} from '../../lib/pwaInstall.js';

/**
 * CTA de instalação do PWA (gap id4279): só aparece quando há um
 * `beforeinstallprompt` diferido capturado no bootstrap, fora do modo
 * standalone e fora do cooldown de dispensa. O clique é o gesto que o
 * navegador exige para `prompt()`; "Agora não" grava o cooldown.
 */
export function InstallBanner() {
  const [state, setState] = useState(() => getPwaInstallState());
  const [installing, setInstalling] = useState(false);

  useEffect(() => subscribePwaInstall(() => setState(getPwaInstallState())), []);

  if (!state.canInstall || state.installed || state.dismissed) return null;

  const handleInstall = async () => {
    setInstalling(true);
    try {
      await promptPwaInstall();
    } finally {
      setInstalling(false);
      setState(getPwaInstallState());
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 w-full z-40 bg-brand/10 border-b border-brand/30 text-ink"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:text-sm font-semibold">
        <div className="flex items-center gap-2">
          <Download className="w-4 h-4 shrink-0 text-ink" aria-hidden="true" />
          <span>Instale o Birth Hub 360 para acesso rápido e uso como aplicativo.</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleInstall}
            disabled={installing}
            aria-busy={installing}
            className="inline-flex min-h-11 items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md bg-brand text-on-brand border border-brand transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {installing ? 'Instalando…' : 'Instalar'}
          </button>
          <button
            type="button"
            onClick={() => dismissPwaInstall()}
            aria-label="Agora não, dispensar convite de instalação"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-ink border border-line transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

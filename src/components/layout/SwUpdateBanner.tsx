import { RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type SwUpdateState, swUpdate } from '../../lib/pwaUpdate.js';

/**
 * Aviso de nova versão do app (service worker) — H30 id4246.
 * Não recarrega sozinho: o usuário decide quando atualizar, para não
 * perder formulário não salvo. "Depois" dispensa até a próxima checagem
 * detectar de novo (novo onNeedRefresh reabre).
 */
export function SwUpdateBanner() {
  const [state, setState] = useState<SwUpdateState>(() => swUpdate.getState());
  const [updating, setUpdating] = useState(false);

  useEffect(() => swUpdate.subscribe(setState), []);

  if (state !== 'need-refresh' && state !== 'offline-ready') return null;

  const needRefresh = state === 'need-refresh';

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 w-full z-40 bg-brand/10 border-b border-brand/30 text-ink"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:text-sm font-semibold">
        <span>
          {needRefresh
            ? 'Nova versão disponível. Atualize quando puder — nada é recarregado sem você confirmar.'
            : 'App pronto para uso offline.'}
        </span>
        <span className="flex items-center gap-2">
          {needRefresh && (
            <button
              type="button"
              disabled={updating}
              aria-busy={updating}
              onClick={() => {
                setUpdating(true);
                void swUpdate.updateNow();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-brand/20 hover:bg-brand/30 text-ink border border-brand/40 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <RefreshCw
                className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{updating ? 'Atualizando…' : 'Atualizar agora'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => swUpdate.dismiss()}
            aria-label="Dispensar aviso de atualização"
            className="inline-flex items-center px-2 py-1 text-xs font-semibold rounded-md text-ink border border-brand/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            <span className="ml-1">Depois</span>
          </button>
        </span>
      </div>
    </div>
  );
}

// UX de atualização do service worker (H30 id4246).
//
// Antes: registerSW({ immediate: true }) com registerType 'autoUpdate' —
// nova versão trocava o SW e recarregava sem aviso (risco de perder
// formulário não salvo), falha de registro era silenciosa e aba SPA aberta
// o dia todo só descobria SW novo em navegação/reload.
//
// Agora (registerType 'prompt' no vite.config): onNeedRefresh emite estado
// para o SwUpdateBanner, que oferece "Atualizar agora" / "Depois";
// onOfflineReady avisa uma vez; onRegisterError registra no console;
// onRegisteredSW agenda checagem periódica (60 min) + ao voltar o foco.

export type SwUpdateState = 'idle' | 'need-refresh' | 'offline-ready' | 'dismissed';

type Listener = (state: SwUpdateState) => void;

let state: SwUpdateState = 'idle';
let applyUpdate: (() => Promise<void>) | null = null;
const listeners = new Set<Listener>();

function emit(next: SwUpdateState) {
  state = next;
  listeners.forEach((l) => {
    l(state);
  });
}

export const swUpdate = {
  getState: () => state,
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Chamado pelo main.tsx com a função retornada por registerSW. */
  setApplyUpdate(fn: (reloadPage?: boolean) => Promise<void>) {
    applyUpdate = () => fn(true);
  },
  onNeedRefresh() {
    emit('need-refresh');
  },
  onOfflineReady() {
    if (state === 'idle') emit('offline-ready');
  },
  dismiss() {
    emit('dismissed');
  },
  async updateNow(): Promise<void> {
    if (applyUpdate) await applyUpdate();
  },
  /** Só para testes: volta ao estado inicial. */
  resetForTest() {
    state = 'idle';
    applyUpdate = null;
    listeners.clear();
  },
};

export interface SwRegistrationLike {
  update: () => Promise<unknown>;
}

export interface SwCheckEnv {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  addEventListener: (type: string, fn: () => void) => void;
  removeEventListener: (type: string, fn: () => void) => void;
  isVisible: () => boolean;
  isOnline: () => boolean;
}

export const SW_UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Checagem periódica de novo SW: a cada 60 min e quando a aba volta a
 * ficar visível/focada. Não checa offline nem com aba oculta no intervalo.
 * Retorna função de limpeza.
 */
export function scheduleSwUpdateChecks(
  registration: SwRegistrationLike,
  env: SwCheckEnv,
  intervalMs: number = SW_UPDATE_CHECK_MS,
): () => void {
  const check = () => {
    if (!env.isOnline()) return;
    // Falha de checagem (rede/servidor) não deve quebrar a aba.
    registration.update().catch(() => undefined);
  };
  const onVisible = () => {
    if (env.isVisible()) check();
  };
  const timer = env.setInterval(() => {
    if (env.isVisible()) check();
  }, intervalMs);
  env.addEventListener('visibilitychange', onVisible);
  env.addEventListener('focus', check);
  return () => {
    env.clearInterval(timer);
    env.removeEventListener('visibilitychange', onVisible);
    env.removeEventListener('focus', check);
  };
}

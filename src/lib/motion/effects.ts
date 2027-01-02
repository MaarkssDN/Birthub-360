/**
 * Efeitos / motion funcional — Agente 35 (Mia), Squad 30.
 *
 * Classificação obrigatória de todo movimento da interface:
 * - `state`: comunica estado (loading, skeleton, spinner, sync em andamento).
 * - `attention`: pede ação pendente (dot de item não lido, alerta acionável).
 *   Só anima enquanto a ação estiver pendente — nunca em loop decorativo.
 * - `decorative`: não comunica nada (partículas, spark, tilt, magnetic, glow).
 *
 * Regras:
 * - `prefers-reduced-motion: reduce` é teto duro: nenhuma animação roda,
 *   e o toggle do usuário nunca religa movimento contra ele. O estado
 *   continua visível de forma estática (ex.: skeleton parado + `aria-busy`).
 * - O toggle "Efeitos" desliga `decorative` e `attention`. Motion de
 *   `state` permanece (é feedback, não enfeite), salvo reduced-motion.
 * - A preferência persiste em `localStorage` e sincroniza entre abas.
 *
 * Ligação no shell (donos fora desta frente — ver README.md desta pasta):
 * `initEffects()` no boot, import de `effects.css` no entrypoint e
 * `<EffectsToggle />` na topbar.
 */

export type MotionKind = 'state' | 'attention' | 'decorative';

export const EFFECTS_STORAGE_KEY = 'birthub360.effects';
export const EFFECTS_CHANGE_EVENT = 'birthub360:effects-change';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface EffectsSnapshot {
  /** Preferência do toggle "Efeitos" (persistida). Padrão: ligado. */
  preference: boolean;
  /** `prefers-reduced-motion: reduce` do sistema operacional/navegador. */
  reducedMotion: boolean;
  /** Decorativo pode animar: toggle ligado E sem reduced-motion. */
  decorativeEnabled: boolean;
  /** Atenção pode pulsar: toggle ligado E sem reduced-motion. */
  attentionEnabled: boolean;
  /** Motion de estado pode animar: só reduced-motion desliga. */
  stateMotionEnabled: boolean;
}

export function parseEffectsPreference(raw: string | null | undefined): boolean {
  return raw !== 'off';
}

export function resolveEffects(preference: boolean, reducedMotion: boolean): EffectsSnapshot {
  const optionalMotion = preference && !reducedMotion;
  return Object.freeze({
    preference,
    reducedMotion,
    decorativeEnabled: optionalMotion,
    attentionEnabled: optionalMotion,
    stateMotionEnabled: !reducedMotion,
  });
}

/**
 * Decide se um movimento pode animar agora.
 * `attention` exige `attentionPending: true`: sem ação pendente, não pulsa.
 */
export function shouldAnimate(
  kind: MotionKind,
  snapshot: EffectsSnapshot,
  options: { attentionPending?: boolean } = {},
): boolean {
  if (kind === 'state') return snapshot.stateMotionEnabled;
  if (kind === 'attention') return snapshot.attentionEnabled && options.attentionPending === true;
  return snapshot.decorativeEnabled;
}

export interface EffectsEnvironment {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  matchMedia?: ((query: string) => MediaQueryList) | null;
  root?: { dataset: Record<string, string | undefined> } | null;
  eventTarget?: Pick<
    EventTarget,
    'addEventListener' | 'removeEventListener' | 'dispatchEvent'
  > | null;
}

function defaultEnvironment(): EffectsEnvironment {
  const hasWindow = typeof window !== 'undefined';
  let storage: EffectsEnvironment['storage'] = null;
  if (hasWindow) {
    try {
      storage = window.localStorage;
    } catch {
      storage = null; // modo privado / storage bloqueado: preferência só em memória
    }
  }
  return {
    storage,
    matchMedia:
      hasWindow && typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null,
    root: typeof document !== 'undefined' ? document.documentElement : null,
    eventTarget: hasWindow ? window : null,
  };
}

export interface EffectsStore {
  getSnapshot: () => EffectsSnapshot;
  subscribe: (listener: () => void) => () => void;
  setPreference: (on: boolean) => void;
  togglePreference: () => void;
  /** Reflete o estado em `data-effects` / `data-reduced-motion` no `<html>`. */
  apply: () => EffectsSnapshot;
  destroy: () => void;
}

export function createEffectsStore(environment: EffectsEnvironment = {}): EffectsStore {
  const defaults = defaultEnvironment();
  const storage = environment.storage !== undefined ? environment.storage : defaults.storage;
  const matchMedia =
    environment.matchMedia !== undefined ? environment.matchMedia : defaults.matchMedia;
  const root = environment.root !== undefined ? environment.root : defaults.root;
  const eventTarget =
    environment.eventTarget !== undefined ? environment.eventTarget : defaults.eventTarget;

  const mediaQuery = matchMedia ? matchMedia(REDUCED_MOTION_QUERY) : null;

  const readPreference = (): boolean => {
    try {
      return parseEffectsPreference(storage?.getItem(EFFECTS_STORAGE_KEY));
    } catch {
      return true;
    }
  };

  let preference = readPreference();
  let snapshot = resolveEffects(preference, mediaQuery?.matches ?? false);
  const listeners = new Set<() => void>();

  const apply = (): EffectsSnapshot => {
    if (root) {
      root.dataset.effects = snapshot.preference ? 'on' : 'off';
      root.dataset.reducedMotion = snapshot.reducedMotion ? 'reduce' : 'no-preference';
    }
    return snapshot;
  };

  const refresh = (nextPreference: boolean): void => {
    const next = resolveEffects(nextPreference, mediaQuery?.matches ?? false);
    if (next.preference === snapshot.preference && next.reducedMotion === snapshot.reducedMotion) {
      return;
    }
    preference = nextPreference;
    snapshot = next;
    apply();
    for (const listener of listeners) listener();
  };

  const onMediaChange = (): void => refresh(preference);
  const onStorage = (event: Event): void => {
    const storageEvent = event as StorageEvent;
    if (storageEvent.key !== null && storageEvent.key !== EFFECTS_STORAGE_KEY) return;
    refresh(readPreference());
  };
  let dispatchingOwnChange = false;
  const onExternalChange = (): void => {
    if (!dispatchingOwnChange) refresh(readPreference());
  };

  if (mediaQuery) {
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onMediaChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onMediaChange); // Safari antigo
    }
  }
  eventTarget?.addEventListener('storage', onStorage);
  eventTarget?.addEventListener(EFFECTS_CHANGE_EVENT, onExternalChange);

  const setPreference = (on: boolean): void => {
    try {
      storage?.setItem(EFFECTS_STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      // Storage indisponível: a preferência vale só nesta sessão.
    }
    refresh(on);
    dispatchingOwnChange = true;
    try {
      eventTarget?.dispatchEvent(new Event(EFFECTS_CHANGE_EVENT));
    } finally {
      dispatchingOwnChange = false;
    }
  };

  apply();

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setPreference,
    togglePreference: () => setPreference(!preference),
    apply,
    destroy: () => {
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', onMediaChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(onMediaChange);
        }
      }
      eventTarget?.removeEventListener('storage', onStorage);
      eventTarget?.removeEventListener(EFFECTS_CHANGE_EVENT, onExternalChange);
      listeners.clear();
    },
  };
}

let sharedStore: EffectsStore | null = null;

export function getEffectsStore(): EffectsStore {
  if (!sharedStore) sharedStore = createEffectsStore();
  return sharedStore;
}

/**
 * Chamar no boot, antes do primeiro render, para o `<html>` já nascer com
 * `data-effects` correto e não haver flash de movimento decorativo.
 */
export function initEffects(): EffectsSnapshot {
  return getEffectsStore().apply();
}

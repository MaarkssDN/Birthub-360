import { useSyncExternalStore } from 'react';
import { getEffectsStore, shouldAnimate, type EffectsSnapshot, type MotionKind } from './effects';

/** Estado atual de efeitos (toggle + reduced-motion), reativo a mudanças. */
export function useEffects(): EffectsSnapshot {
  const store = getEffectsStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/**
 * Atalho para componentes decorativos:
 * `if (!useMotionEnabled('decorative')) return null;`
 * Para `attention`, passe `{ attentionPending }` — sem ação pendente não pulsa.
 */
export function useMotionEnabled(
  kind: MotionKind,
  options: { attentionPending?: boolean } = {},
): boolean {
  return shouldAnimate(kind, useEffects(), options);
}

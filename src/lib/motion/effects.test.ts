import { describe, expect, it, vi } from 'vitest';
import {
  createEffectsStore,
  EFFECTS_STORAGE_KEY,
  parseEffectsPreference,
  resolveEffects,
  shouldAnimate,
  type EffectsEnvironment,
} from './effects';

function fakeEnvironment(options: { stored?: string | null; reduced?: boolean } = {}) {
  const data = new Map<string, string>();
  if (options.stored != null) data.set(EFFECTS_STORAGE_KEY, options.stored);
  const mediaListeners = new Set<() => void>();
  const mediaQuery = {
    matches: options.reduced ?? false,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_type: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => mediaListeners.delete(listener),
    addListener: (listener: () => void) => mediaListeners.add(listener),
    removeListener: (listener: () => void) => mediaListeners.delete(listener),
    dispatchEvent: () => true,
    onchange: null,
  };
  const root = { dataset: {} as Record<string, string | undefined> };
  const eventTarget = new EventTarget();
  const environment: EffectsEnvironment = {
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
    },
    matchMedia: () => mediaQuery as unknown as MediaQueryList,
    root,
    eventTarget,
  };
  return {
    environment,
    data,
    root,
    eventTarget,
    setReduced(matches: boolean) {
      mediaQuery.matches = matches;
      for (const listener of mediaListeners) listener();
    },
  };
}

describe('parseEffectsPreference / resolveEffects', () => {
  it('padrão ligado; só "off" desliga', () => {
    expect(parseEffectsPreference(null)).toBe(true);
    expect(parseEffectsPreference(undefined)).toBe(true);
    expect(parseEffectsPreference('on')).toBe(true);
    expect(parseEffectsPreference('off')).toBe(false);
  });

  it('matriz toggle × reduced-motion', () => {
    expect(resolveEffects(true, false)).toMatchObject({
      decorativeEnabled: true,
      attentionEnabled: true,
      stateMotionEnabled: true,
    });
    expect(resolveEffects(false, false)).toMatchObject({
      decorativeEnabled: false,
      attentionEnabled: false,
      stateMotionEnabled: true, // loading continua: é feedback, não enfeite
    });
    // Reduced-motion é teto duro: toggle ligado não religa nada.
    expect(resolveEffects(true, true)).toMatchObject({
      decorativeEnabled: false,
      attentionEnabled: false,
      stateMotionEnabled: false,
    });
    expect(resolveEffects(false, true)).toMatchObject({
      decorativeEnabled: false,
      attentionEnabled: false,
      stateMotionEnabled: false,
    });
  });
});

describe('shouldAnimate (classificação state × attention × decorative)', () => {
  const on = resolveEffects(true, false);
  const off = resolveEffects(false, false);
  const reduced = resolveEffects(true, true);

  it('decorative segue o toggle e o reduced-motion', () => {
    expect(shouldAnimate('decorative', on)).toBe(true);
    expect(shouldAnimate('decorative', off)).toBe(false);
    expect(shouldAnimate('decorative', reduced)).toBe(false);
  });

  it('attention só pulsa com ação pendente', () => {
    expect(shouldAnimate('attention', on)).toBe(false);
    expect(shouldAnimate('attention', on, { attentionPending: false })).toBe(false);
    expect(shouldAnimate('attention', on, { attentionPending: true })).toBe(true);
    expect(shouldAnimate('attention', off, { attentionPending: true })).toBe(false);
    expect(shouldAnimate('attention', reduced, { attentionPending: true })).toBe(false);
  });

  it('state anima com toggle desligado, mas não com reduced-motion', () => {
    expect(shouldAnimate('state', off)).toBe(true);
    expect(shouldAnimate('state', reduced)).toBe(false);
  });
});

describe('createEffectsStore', () => {
  it('lê preferência persistida e reflete no <html>', () => {
    const fake = fakeEnvironment({ stored: 'off' });
    const store = createEffectsStore(fake.environment);
    expect(store.getSnapshot().preference).toBe(false);
    expect(fake.root.dataset.effects).toBe('off');
    expect(fake.root.dataset.reducedMotion).toBe('no-preference');
    store.destroy();
  });

  it('toggle persiste, notifica e atualiza data-effects', () => {
    const fake = fakeEnvironment();
    const store = createEffectsStore(fake.environment);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.togglePreference();
    expect(store.getSnapshot()).toMatchObject({ preference: false, decorativeEnabled: false });
    expect(fake.data.get(EFFECTS_STORAGE_KEY)).toBe('off');
    expect(fake.root.dataset.effects).toBe('off');
    expect(listener).toHaveBeenCalledTimes(1);

    store.setPreference(true);
    expect(fake.data.get(EFFECTS_STORAGE_KEY)).toBe('on');
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.togglePreference();
    expect(listener).toHaveBeenCalledTimes(2);
    store.destroy();
  });

  it('snapshot é estável entre leituras (useSyncExternalStore)', () => {
    const store = createEffectsStore(fakeEnvironment().environment);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
    const before = store.getSnapshot();
    store.setPreference(false);
    expect(store.getSnapshot()).not.toBe(before);
    store.destroy();
  });

  it('mudança de reduced-motion no sistema desliga tudo na hora', () => {
    const fake = fakeEnvironment();
    const store = createEffectsStore(fake.environment);
    expect(store.getSnapshot().decorativeEnabled).toBe(true);

    fake.setReduced(true);
    expect(store.getSnapshot()).toMatchObject({
      preference: true,
      reducedMotion: true,
      decorativeEnabled: false,
      stateMotionEnabled: false,
    });
    expect(fake.root.dataset.reducedMotion).toBe('reduce');

    fake.setReduced(false);
    expect(store.getSnapshot().decorativeEnabled).toBe(true);
    store.destroy();
  });

  it('sincroniza entre abas pelo evento storage', () => {
    const fake = fakeEnvironment();
    const store = createEffectsStore(fake.environment);
    fake.data.set(EFFECTS_STORAGE_KEY, 'off');
    fake.eventTarget.dispatchEvent(
      Object.assign(new Event('storage'), { key: EFFECTS_STORAGE_KEY }),
    );
    expect(store.getSnapshot().preference).toBe(false);

    // Chave de outra preferência não mexe nos efeitos.
    fake.data.set(EFFECTS_STORAGE_KEY, 'on');
    fake.eventTarget.dispatchEvent(Object.assign(new Event('storage'), { key: 'outra-coisa' }));
    expect(store.getSnapshot().preference).toBe(false);
    store.destroy();
  });

  it('storage indisponível não quebra nem reverte o toggle', () => {
    const fake = fakeEnvironment();
    const store = createEffectsStore({
      ...fake.environment,
      storage: {
        getItem: () => {
          throw new Error('bloqueado');
        },
        setItem: () => {
          throw new Error('bloqueado');
        },
      },
    });
    expect(store.getSnapshot().preference).toBe(true);
    store.setPreference(false);
    expect(store.getSnapshot().preference).toBe(false);
    expect(fake.root.dataset.effects).toBe('off');
    store.destroy();
  });

  it('sem window/document (SSR/Node) usa padrões seguros', () => {
    const store = createEffectsStore({
      storage: null,
      matchMedia: null,
      root: null,
      eventTarget: null,
    });
    expect(store.getSnapshot()).toMatchObject({ preference: true, reducedMotion: false });
    store.togglePreference();
    expect(store.getSnapshot().preference).toBe(false);
    store.destroy();
  });
});

/**
 * Captura do `beforeinstallprompt` (PWA) — gap id4279.
 *
 * O listener precisa ser registrado cedo no bootstrap (`main.tsx`), antes das
 * rotas lazy, para não perder o evento: o navegador dispara uma única vez e,
 * sem `preventDefault()`, decide sozinho quando mostrar o mini-infobar.
 * Guardamos o evento diferido e expomos um CTA próprio ("Instalar") no shell.
 *
 * Contrato do evento: `prompt()` é de uso único e exige gesto do usuário —
 * depois de `userChoice` o evento é descartado e nunca reusado. Dispensa do
 * banner grava cooldown persistido para não insistir a cada sessão. Em modo
 * standalone (app já instalado) nada é oferecido.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaInstallState {
  /** Há um prompt diferido pronto para o CTA. */
  canInstall: boolean;
  /** App já instalado / rodando standalone — não oferecer. */
  installed: boolean;
  /** Banner dispensado dentro do cooldown. */
  dismissed: boolean;
}

export const INSTALL_DISMISS_KEY = '@birthhub360:pwa-install-dismissed-at';
export const INSTALL_DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
let dismissedAt: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function subscribePwaInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isStandaloneDisplay(
  win: Pick<Window, 'matchMedia'> & { navigator: { standalone?: boolean } },
): boolean {
  return win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone === true;
}

export function getPwaInstallState(now = Date.now()): PwaInstallState {
  return {
    canInstall: deferredPrompt !== null && !installed,
    installed,
    dismissed: dismissedAt !== null && now - dismissedAt < INSTALL_DISMISS_COOLDOWN_MS,
  };
}

function readDismissedAt(storage: Pick<Storage, 'getItem'> | undefined): number | null {
  try {
    const raw = storage?.getItem(INSTALL_DISMISS_KEY);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Registra os listeners globais. Chamar uma vez, cedo, no bootstrap.
 * Retorna função de limpeza (testes).
 */
export function initPwaInstall(win: Window = window): () => void {
  installed = isStandaloneDisplay(win as never);
  dismissedAt = readDismissedAt(win.localStorage);

  const onBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  };
  const onAppInstalled = () => {
    installed = true;
    deferredPrompt = null;
    notify();
  };

  win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  win.addEventListener('appinstalled', onAppInstalled);
  notify();

  return () => {
    win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    win.removeEventListener('appinstalled', onAppInstalled);
  };
}

/**
 * Dispara o prompt nativo a partir do gesto do usuário (CTA).
 * Consome o evento diferido: nunca reusado após `userChoice`.
 */
export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt;
  if (!event || installed) return 'unavailable';
  deferredPrompt = null;
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'accepted') installed = true;
  notify();
  return outcome;
}

/** Dispensa o banner e grava o cooldown persistido. */
export function dismissPwaInstall(
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
  now = Date.now(),
): void {
  dismissedAt = now;
  try {
    storage?.setItem(INSTALL_DISMISS_KEY, String(now));
  } catch {
    // storage indisponível (modo privado): cooldown vale só nesta sessão.
  }
  notify();
}

/** Apenas para testes: zera o estado do módulo. */
export function resetPwaInstallForTests(): void {
  deferredPrompt = null;
  installed = false;
  dismissedAt = null;
  listeners.clear();
}

import { parseNativeDeepLinkToRoute } from '../../mobile/deeplinks/handler.js';
import { type PushPlatform, pushDevicesApi } from './pushDevices.api.js';

/**
 * Registro nativo de push (OP-005, Pia 84 — 23/12/2026).
 *
 * Liga o plugin @capacitor/push-notifications ao registro de aparelhos já
 * existente (pushDevicesApi, pilha f75578ce): pede a permissão runtime
 * (POST_NOTIFICATIONS no Android 13+ via requestPermissions do plugin),
 * registra no FCM/APNS e envia o token real ao backend, que é quem o sender
 * FCM do Paco 68 (f0a6fde44d) consome pelo plano de despacho.
 *
 * Verdade de estado: sem google-services.json real no build Android (ou sem
 * entitlement APNS no iOS) o registro nativo falha e o erro é devolvido como
 * 'registration_error' — nenhum token é inventado e nenhuma entrega é afirmada.
 * O token nunca vai para log; só é guardado localmente para rotação
 * (previousToken) e desregistro no logout.
 */

export type PushRegistrationStatus =
  | 'unsupported'
  | 'permission_denied'
  | 'registered'
  | 'registration_error';

export interface PushRegistrationResult {
  status: PushRegistrationStatus;
  platform: PushPlatform | null;
}

export interface PushPluginAdapter {
  isNativePlatform(): boolean;
  getPlatform(): string;
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  addListener(event: 'registration', handler: (token: { value: string }) => void): Promise<unknown>;
  addListener(
    event: 'registrationError',
    handler: (error: { error?: string }) => void,
  ): Promise<unknown>;
  addListener(
    event: 'pushNotificationActionPerformed',
    handler: (action: { notification: { data?: Record<string, unknown> } }) => void,
  ): Promise<unknown>;
}

export interface PushRegistrationDeps {
  plugin: PushPluginAdapter;
  api: Pick<typeof pushDevicesApi, 'register' | 'unregister'>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  navigate: (route: string) => void;
}

const TOKEN_STORAGE_KEY = 'birthhub360:push-device-token';
const REGISTRATION_TIMEOUT_MS = 15_000;

function nativePlatform(raw: string): PushPlatform | null {
  return raw === 'android' || raw === 'ios' ? raw : null;
}

/** Rota interna do toque no push; dado ausente/host estranho cai no hub (/app). */
export function pushActionRoute(data: Record<string, unknown> | undefined): string {
  const deepLink = data?.deepLink;
  if (typeof deepLink !== 'string' || deepLink.trim() === '') return '/app';
  return parseNativeDeepLinkToRoute(deepLink);
}

export async function initPushRegistration(
  deps: PushRegistrationDeps,
): Promise<PushRegistrationResult> {
  const platform = nativePlatform(deps.plugin.getPlatform());
  if (!deps.plugin.isNativePlatform() || platform === null) {
    return { status: 'unsupported', platform: null };
  }

  let permission = await deps.plugin.checkPermissions();
  if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
    permission = await deps.plugin.requestPermissions();
  }
  if (permission.receive !== 'granted') {
    return { status: 'permission_denied', platform };
  }

  // Listeners instalados ANTES de register() e aguardados: com `void`, um
  // evento rapido da bridge nativa pode disparar antes do listener existir
  // e o outcome nunca resolve. Timeout fecha o caso sem evento (sem FCM).
  let settle!: (status: PushRegistrationStatus) => void;
  const outcome = new Promise<PushRegistrationStatus>((resolve) => {
    settle = resolve;
  });
  const timer = setTimeout(() => settle('registration_error'), REGISTRATION_TIMEOUT_MS);
  try {
    await Promise.all([
      deps.plugin.addListener('registration', (token) => {
        const previousToken = deps.storage.getItem(TOKEN_STORAGE_KEY) ?? undefined;
        void deps.api
          .register({
            platform,
            token: token.value,
            ...(previousToken && previousToken !== token.value ? { previousToken } : {}),
          })
          .then(() => {
            deps.storage.setItem(TOKEN_STORAGE_KEY, token.value);
            settle('registered');
          })
          .catch(() => settle('registration_error'));
      }),
      deps.plugin.addListener('registrationError', () => settle('registration_error')),
      deps.plugin.addListener('pushNotificationActionPerformed', (action) => {
        deps.navigate(pushActionRoute(action.notification.data));
      }),
    ]);
    await deps.plugin.register();
  } catch {
    clearTimeout(timer);
    return { status: 'registration_error', platform };
  }
  const status = await outcome;
  clearTimeout(timer);
  return { status, platform };
}

/** Desregistra o aparelho desta conta (logout em aparelho compartilhado). */
export async function unregisterPushDevice(
  deps: Pick<PushRegistrationDeps, 'api' | 'storage'>,
): Promise<boolean> {
  const token = deps.storage.getItem(TOKEN_STORAGE_KEY);
  if (!token) return false;
  try {
    await deps.api.unregister(token);
  } catch {
    return false;
  }
  deps.storage.removeItem(TOKEN_STORAGE_KEY);
  return true;
}

/**
 * Entrada real: carrega o plugin nativo sob demanda (fora do bundle web) e
 * navega pela rota interna validada. Chamador: sessão autenticada no app.
 */
let nativeInitInFlight: Promise<PushRegistrationResult> | null = null;

export function initNativePushRegistration(): Promise<PushRegistrationResult> {
  nativeInitInFlight ??= initNativePushRegistrationOnce();
  return nativeInitInFlight;
}

async function initNativePushRegistrationOnce(): Promise<PushRegistrationResult> {
  const [{ Capacitor }, { PushNotifications }] = await Promise.all([
    import('@capacitor/core'),
    import('@capacitor/push-notifications'),
  ]);
  return initPushRegistration({
    plugin: {
      isNativePlatform: () => Capacitor.isNativePlatform(),
      getPlatform: () => Capacitor.getPlatform(),
      checkPermissions: () => PushNotifications.checkPermissions(),
      requestPermissions: () => PushNotifications.requestPermissions(),
      register: () => PushNotifications.register(),
      addListener: (event, handler) =>
        PushNotifications.addListener(event as never, handler as never),
    },
    api: pushDevicesApi,
    storage: window.localStorage,
    navigate: (route) => {
      window.location.href = route;
    },
  });
}

export async function unregisterNativePushDevice(): Promise<boolean> {
  return unregisterPushDevice({ api: pushDevicesApi, storage: window.localStorage });
}

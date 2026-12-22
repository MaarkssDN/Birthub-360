import { api } from '../../lib/api.js';

/**
 * Cliente do registro de device token (FIX-PUSH-MOBILE-20261215).
 *
 * O token só existe quando o plugin nativo de push estiver instalado e o usuário
 * conceder permissão — este módulo NÃO inventa token nem afirma entrega. Quem chama
 * deve obter o token do provedor nativo (FCM/APNS via Capacitor) e desregistrar no
 * logout, antes de outra conta entrar no mesmo aparelho.
 */
export type PushPlatform = 'android' | 'ios' | 'web';

export interface QuietHours {
  startHour: number;
  endHour: number;
  utcOffsetMinutes: number;
}

export interface PushDeviceSummary {
  id: string;
  platform: PushPlatform;
  appVersion: string | null;
  enabled: boolean;
  showBodyOnLockScreen: boolean;
  quietHours: QuietHours | null;
  disabledKinds: string[];
  createdAt: string;
  lastSeenAt: string;
}

export const pushDevicesApi = {
  register: (input: {
    platform: PushPlatform;
    token: string;
    appVersion?: string;
    enabled?: boolean;
    showBodyOnLockScreen?: boolean;
    quietHours?: QuietHours | null;
    disabledKinds?: string[];
    previousToken?: string;
  }) => api.post<PushDeviceSummary>('/api/notifications/push-devices', input),
  updatePreferences: (
    deviceId: string,
    prefs: {
      enabled?: boolean;
      showBodyOnLockScreen?: boolean;
      quietHours?: QuietHours | null;
      disabledKinds?: string[];
    },
  ) =>
    api.patch<{ id: string }>(
      `/api/notifications/push-devices/${encodeURIComponent(deviceId)}`,
      prefs,
    ),
  listOwn: () => api.get<{ items: PushDeviceSummary[] }>('/api/notifications/push-devices'),
  unregister: (token: string) =>
    api.delete<void>('/api/notifications/push-devices', {
      body: JSON.stringify({ token }),
    }),
};

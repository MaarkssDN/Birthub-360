// @vitest-environment node
/**
 * Regressão 68 PACO 2027-01-02 (lock paco68-pushdevices-patch, defeito Téo 04):
 * PATCH /notifications/push-devices/:deviceId descartava quietHours/disabledKinds
 * em silêncio (200 sem aplicar). Handler deve repassar os 4 campos ao service e
 * o GET seguinte reflete o estado. Piloto FCM/APNS fora de escopo (NO-GO).
 */
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  device: {
    id: 'dev-1',
    platform: 'android',
    appVersion: '1.0.0',
    enabled: true,
    showBodyOnLockScreen: true,
    quietHours: null as { startHour: number; endHour: number; utcOffsetMinutes: number } | null,
    disabledKinds: [] as string[],
    createdAt: '2027-01-02T00:00:00.000Z',
    lastSeenAt: '2027-01-02T00:00:00.000Z',
  },
  lastPrefs: null as Record<string, unknown> | null,
}));

vi.mock('../../../../src/features/notifications/notification.service.js', () => ({
  notificationService: { list: vi.fn(async () => []), unreadCount: vi.fn(async () => 0) },
}));

vi.mock('../../../../src/features/notifications/push/pushDevice.service.js', () => {
  class PushDeviceValidationError extends Error {}
  class PushDeviceConflictError extends Error {}
  return {
    PushDeviceValidationError,
    PushDeviceConflictError,
    pushDeviceService: {
      listOwn: vi.fn(async () => [{ ...state.device }]),
      updatePreferences: vi.fn(
        async (_org: string, _user: string, deviceId: string, prefs: Record<string, unknown>) => {
          state.lastPrefs = prefs;
          if (deviceId !== state.device.id) return false;
          for (const key of ['enabled', 'showBodyOnLockScreen', 'quietHours', 'disabledKinds']) {
            if (prefs[key] !== undefined) {
              (state.device as Record<string, unknown>)[key] = prefs[key];
            }
          }
          return true;
        },
      ),
    },
  };
});

import { notificationRoutes } from '../../../../src/features/notifications/notification.routes.js';

let base = '';
let server: ReturnType<express.Express['listen']>;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: unknown }).user = {
      id: 'user-1',
      organizationId: 'org-1',
      role: 'ADMIN',
    };
    next();
  });
  app.use('/api/notifications', notificationRoutes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('PATCH push-devices aplica quietHours/disabledKinds (Téo 04)', () => {
  it('PATCH com os 4 campos → GET reflete quietHours e disabledKinds', async () => {
    const patch = await fetch(`${base}/api/notifications/push-devices/dev-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        enabled: false,
        showBodyOnLockScreen: false,
        quietHours: { startHour: 22, endHour: 7, utcOffsetMinutes: -180 },
        disabledKinds: ['Info', 'Warning'],
      }),
    });
    expect(patch.status).toBe(200);
    expect(state.lastPrefs).toEqual({
      enabled: false,
      showBodyOnLockScreen: false,
      quietHours: { startHour: 22, endHour: 7, utcOffsetMinutes: -180 },
      disabledKinds: ['Info', 'Warning'],
    });

    const get = await fetch(`${base}/api/notifications/push-devices`);
    expect(get.status).toBe(200);
    const body = (await get.json()) as { data: { items: Array<Record<string, unknown>> } };
    expect(body.data.items[0].quietHours).toEqual({
      startHour: 22,
      endHour: 7,
      utcOffsetMinutes: -180,
    });
    expect(body.data.items[0].disabledKinds).toEqual(['Info', 'Warning']);
    expect(body.data.items[0].enabled).toBe(false);
  });

  it('PATCH quietHours null limpa; campo ausente não mexe', async () => {
    const patch = await fetch(`${base}/api/notifications/push-devices/dev-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quietHours: null }),
    });
    expect(patch.status).toBe(200);
    expect(state.lastPrefs?.quietHours).toBeNull();
    expect(state.lastPrefs?.disabledKinds).toBeUndefined();
    const get = await fetch(`${base}/api/notifications/push-devices`);
    const body = (await get.json()) as { data: { items: Array<Record<string, unknown>> } };
    expect(body.data.items[0].quietHours).toBeNull();
    expect(body.data.items[0].disabledKinds).toEqual(['Info', 'Warning']);
  });

  it('PATCH em device de outro dono → 404', async () => {
    const patch = await fetch(`${base}/api/notifications/push-devices/dev-alheio`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quietHours: { startHour: 1, endHour: 2, utcOffsetMinutes: 0 } }),
    });
    expect(patch.status).toBe(404);
  });
});

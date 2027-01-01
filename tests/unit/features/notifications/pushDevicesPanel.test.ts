// @vitest-environment node
/**
 * LOTE 41 (Agente 84 — Pia): painel de dispositivos de push.
 * describePushDevice é a linha que o usuário lê para conferir aparelho,
 * opt-out e silêncio — sem token, sem promessa de entrega.
 */
import { describe, expect, it } from 'vitest';
import { describePushDevice } from '../../../../src/features/notifications/components/PushDevicesPanel.js';

const base = {
  id: 'dev-1',
  platform: 'android' as const,
  appVersion: '1.2.0',
  enabled: true,
  showBodyOnLockScreen: false,
  quietHours: null,
  disabledKinds: [],
  createdAt: '2026-12-16T00:00:00Z',
  lastSeenAt: '2026-12-16T11:00:00Z',
};

describe('describePushDevice', () => {
  it('descreve plataforma, versão, opt-out e silêncio sem vazar token', () => {
    expect(describePushDevice(base)).toBe('Android · v1.2.0 · push ligado');
    expect(
      describePushDevice({
        ...base,
        platform: 'ios',
        appVersion: null,
        enabled: false,
        quietHours: { startHour: 22, endHour: 7, utcOffsetMinutes: -180 },
      }),
    ).toBe('iOS · push desligado · silêncio 22h–7h');
    expect(describePushDevice({ ...base, platform: 'web' })).toContain('Web');
  });
});

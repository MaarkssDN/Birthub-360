// @vitest-environment node
/**
 * FIX-PUSH-2-20261215 (Agente 84 — Pia): plano de despacho sem provedor.
 * Prova que plano nunca é entrega, payload de lock screen não vaza conteúdo,
 * dedup é estável por tenant/usuário/notificação e erro de provedor classifica
 * poda/retry/fatal para o sender futuro.
 */
import { describe, expect, it } from 'vitest';
import {
  classifyPushProviderError,
  nextRetryDelayMs,
  planPushDispatch,
} from '../../../../src/features/notifications/push/pushDispatch.js';

const device = {
  id: 'dev-1',
  platform: 'android',
  appVersion: '1.0.0',
  enabled: true,
  showBodyOnLockScreen: false,
  quietHours: null,
  disabledKinds: [],
  createdAt: new Date('2026-12-15T18:00:00Z'),
  lastSeenAt: new Date('2026-12-15T18:00:00Z'),
};
const base = {
  organizationId: 'org-1',
  userId: 'user-1',
  notificationId: 'notif-1',
  title: 'Lead quente',
  body: 'Cliente X pediu proposta de R$ 50 mil',
  entity: 'lead',
  entityId: 'lead-1',
  devices: [device],
  providerConfigured: false,
};

describe('planPushDispatch', () => {
  it('com aparelho e sem provedor: provider_not_configured, nunca entregue', () => {
    const plan = planPushDispatch(base);
    expect(plan.state).toBe('provider_not_configured');
    expect(plan.delivered).toBe(false);
    expect(plan.deviceCount).toBe(1);
    expect(plan.targets).toEqual([{ deviceId: 'dev-1', platform: 'android' }]);
    expect(JSON.stringify(plan)).not.toContain('token');
  });

  it('sem aparelho registrado e com provedor pronto são estados distintos', () => {
    expect(planPushDispatch({ ...base, devices: [] }).state).toBe('no_registered_devices');
    const ready = planPushDispatch({ ...base, providerConfigured: true });
    expect(ready.state).toBe('ready_to_dispatch');
    expect(ready.delivered).toBe(false);
  });

  it('lock screen não vaza corpo sem consentimento; deep link leva à entidade', () => {
    const plan = planPushDispatch(base);
    expect(plan.payload.body).not.toContain('Cliente X');
    // Data só {kind, recordId, tenantId}; deepLink derivado fica no plano.
    expect(plan.payload.data).toEqual({ kind: 'lead', recordId: 'lead-1', tenantId: 'org-1' });
    expect(plan.deepLink).toBe('birthhub360://mobile/pipeline/lead-1');
    const consented = planPushDispatch({ ...base, showBodyOnLockScreen: true });
    expect(consented.payload.body).toContain('Cliente X');
  });

  it('dedupKey estável e isolado por tenant/usuário; TTL limitado', () => {
    const a = planPushDispatch(base);
    const b = planPushDispatch(base);
    expect(a.dedupKey).toBe(b.dedupKey);
    expect(planPushDispatch({ ...base, organizationId: 'org-2' }).dedupKey).not.toBe(a.dedupKey);
    expect(planPushDispatch({ ...base, userId: 'user-2' }).dedupKey).not.toBe(a.dedupKey);
    expect(planPushDispatch({ ...base, ttlSeconds: 999_999_999 }).ttlSeconds).toBe(7 * 24 * 3600);
    expect(planPushDispatch({ ...base, ttlSeconds: -5 }).ttlSeconds).toBe(0);
  });
});

describe('FIX-PUSH-3 — opt-out e consentimento por dispositivo', () => {
  it('aparelho desabilitado nunca é alvo', () => {
    const plan = planPushDispatch({
      ...base,
      devices: [{ ...device, enabled: false }],
      providerConfigured: true,
    });
    expect(plan.state).toBe('no_registered_devices');
    expect(plan.targets).toEqual([]);
  });

  it('corpo na lock screen só com consentimento de todos os alvos', () => {
    const consented = { ...device, id: 'dev-2', showBodyOnLockScreen: true };
    expect(planPushDispatch({ ...base, devices: [consented] }).payload.body).toContain(
      'Cliente X',
    );
    expect(
      planPushDispatch({ ...base, devices: [device, consented] }).payload.body,
    ).not.toContain('Cliente X');
  });
});

describe('FIX-PUSH-6 — horário de silêncio', () => {
  const quiet = { startHour: 22, endHour: 7, utcOffsetMinutes: -180 };
  it('madrugada local adia, prioridade alta fura, dia não adia', () => {
    const madrugadaBrt = new Date('2026-12-16T05:00:00Z'); // 02:00 BRT
    expect(
      planPushDispatch({ ...base, providerConfigured: true, quietHours: quiet, now: madrugadaBrt })
        .state,
    ).toBe('deferred_quiet_hours');
    expect(
      planPushDispatch({
        ...base,
        providerConfigured: true,
        quietHours: quiet,
        now: madrugadaBrt,
        priority: 'high',
      }).state,
    ).toBe('ready_to_dispatch');
    const diaBrt = new Date('2026-12-16T15:00:00Z'); // 12:00 BRT
    expect(
      planPushDispatch({ ...base, providerConfigured: true, quietHours: quiet, now: diaBrt })
        .state,
    ).toBe('ready_to_dispatch');
  });
});

describe('LOTE36 — silêncio por aparelho e backoff', () => {
  const quiet = { startHour: 22, endHour: 7, utcOffsetMinutes: -180 };
  const madrugadaBrt = new Date('2026-12-16T05:00:00Z');

  it('aparelho em silêncio sai dos alvos; o outro continua', () => {
    const plan = planPushDispatch({
      ...base,
      providerConfigured: true,
      now: madrugadaBrt,
      devices: [{ ...device, quietHours: quiet }, { ...device, id: 'dev-2' }],
    });
    expect(plan.state).toBe('ready_to_dispatch');
    expect(plan.targets).toEqual([{ deviceId: 'dev-2', platform: 'android' }]);
    expect(plan.deferredDeviceCount).toBe(1);
    const allQuiet = planPushDispatch({
      ...base,
      providerConfigured: true,
      now: madrugadaBrt,
      devices: [{ ...device, quietHours: quiet }],
    });
    expect(allQuiet.state).toBe('deferred_quiet_hours');
    expect(allQuiet.deviceCount).toBe(0);
  });

  it('backoff só para transitório, com teto e jitter determinístico', () => {
    const key = 'a'.repeat(64);
    expect(nextRetryDelayMs(1, 'UNREGISTERED', key)).toBeNull();
    expect(nextRetryDelayMs(1, 'InvalidArgument', key)).toBeNull();
    expect(nextRetryDelayMs(6, 'UNAVAILABLE', key)).toBeNull();
    const first = nextRetryDelayMs(1, 'UNAVAILABLE', key);
    expect(first).toBe(nextRetryDelayMs(1, 'UNAVAILABLE', key));
    expect(first).toBeGreaterThanOrEqual(30_000);
    expect(nextRetryDelayMs(5, '429', key)).toBeLessThanOrEqual(30 * 60_000 + 10_000);
  });
});

describe('LOTE48 — categoria silenciada por aparelho', () => {
  it('kind silenciado sai dos alvos; todos silenciados = muted_by_category', () => {
    const muted = { ...device, disabledKinds: ['Info', 'Warning'] };
    const plan = planPushDispatch({
      ...base,
      providerConfigured: true,
      kind: 'Info',
      devices: [muted, { ...device, id: 'dev-2' }],
    });
    expect(plan.targets).toEqual([{ deviceId: 'dev-2', platform: 'android' }]);
    const all = planPushDispatch({ ...base, providerConfigured: true, kind: 'Warning', devices: [muted] });
    expect(all.state).toBe('muted_by_category');
    const alert = planPushDispatch({ ...base, providerConfigured: true, kind: 'Alert', devices: [muted] });
    expect(alert.state).toBe('ready_to_dispatch');
  });
});

describe('badge do ícone', () => {
  it('unreadCount vira badge limitado 0–999; ausente = sem badge', () => {
    expect(planPushDispatch({ ...base, providerConfigured: true, unreadCount: 7 }).payload.badge).toBe(7);
    expect(planPushDispatch({ ...base, providerConfigured: true, unreadCount: 5000 }).payload.badge).toBe(999);
    expect(planPushDispatch({ ...base, providerConfigured: true, unreadCount: -3 }).payload.badge).toBe(0);
    expect(planPushDispatch({ ...base, providerConfigured: true }).payload.badge).toBeUndefined();
  });
});

describe('classifyPushProviderError', () => {
  it('token morto poda, transitório repete, configuração é fatal', () => {
    expect(classifyPushProviderError('UNREGISTERED')).toBe('prune');
    expect(classifyPushProviderError('BadDeviceToken')).toBe('prune');
    expect(classifyPushProviderError('410')).toBe('prune');
    expect(classifyPushProviderError('UNAVAILABLE')).toBe('retry');
    expect(classifyPushProviderError('429')).toBe('retry');
    expect(classifyPushProviderError('InvalidArgument')).toBe('fatal');
    expect(classifyPushProviderError('SenderIdMismatch')).toBe('fatal');
  });
});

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
  planPushDispatch,
} from '../../../../src/features/notifications/push/pushDispatch.js';

const device = {
  id: 'dev-1',
  platform: 'android',
  appVersion: '1.0.0',
  enabled: true,
  showBodyOnLockScreen: false,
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
    expect(plan.payload.data.deepLink).toBe('birthhub360://crm?lead=lead-1');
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

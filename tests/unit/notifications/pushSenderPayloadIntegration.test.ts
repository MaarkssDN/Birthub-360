// @vitest-environment node
/**
 * Integração sender/resolver × payload Paco (84 Pia sobre #1573/#1572):
 * data só {kind, recordId, tenantId}, recordId opaco nunca phoneE164,
 * tenant divergente bloqueia genérico, legado mapeado sem chutar prefixo.
 */
import { describe, expect, it } from 'vitest';
import { planPushDispatch } from '../../../src/features/notifications/push/pushDispatch.js';
import { resolvePushTapData } from '../../../src/features/notifications/push-deeplink/pushTapResolution.js';

const device = { id: 'dev-1', platform: 'android', enabled: true } as never;
const base = {
  organizationId: 'org-1',
  userId: 'user-1',
  notificationId: 'notif-1',
  title: 'Lead quente',
  body: 'Corpo',
  devices: [device],
  providerConfigured: true,
};

describe('sender: data só kind/recordId/tenantId', () => {
  it('lead/deal/task/activity/conversation emitem só os 3 campos', () => {
    for (const entity of ['lead', 'deal', 'task', 'activity', 'conversation']) {
      const plan = planPushDispatch({ ...base, entity, entityId: 'rec-1' });
      expect(plan.payload.data).toEqual({ kind: entity, recordId: 'rec-1', tenantId: 'org-1' });
    }
  });

  it('phoneE164/e-mail como entityId nunca vira recordId: data vazio', () => {
    for (const entityId of ['+5516999990000', '5516999990000', 'a@b.com']) {
      const plan = planPushDispatch({ ...base, entity: 'conversation', entityId });
      expect(plan.payload.data).toEqual({});
      expect(JSON.stringify(plan)).not.toContain(entityId);
    }
  });

  it('contact/company/desconhecido/sem entidade: sem destino chutado', () => {
    for (const entity of ['contact', 'company', 'crm360', null]) {
      const plan = planPushDispatch({ ...base, entity, entityId: 'rec-1' });
      expect(plan.payload.data).toEqual({});
      expect(plan.deepLink).toBe('birthhub360://notifications');
    }
  });
});

describe('resolver do toque', () => {
  it('estruturado válido abre detalhe; divergente/sem tenant bloqueia genérico', () => {
    const data = { kind: 'lead', recordId: 'rec-1', tenantId: 'org-1' };
    expect(resolvePushTapData(data, 'org-1')).toMatchObject({
      status: 'ok',
      route: '/app/mobile/pipeline/rec-1',
    });
    const blocked = resolvePushTapData(data, 'org-2');
    expect(blocked.status).toBe('bloqueado');
    expect(JSON.stringify(blocked)).not.toContain('rec-1');
    // Sem tenantId no payload: inválido fail-closed (mais estrito que #1572).
    expect(resolvePushTapData({ kind: 'lead', recordId: 'rec-1' }, 'org-1').status).toBe(
      'invalido',
    );
    expect(resolvePushTapData(data, null).status).toBe('bloqueado');
  });

  it('misto/extra/vazio é inválido; legado provado mapeia, resto não chuta', () => {
    expect(
      resolvePushTapData(
        { kind: 'lead', recordId: 'rec-1', tenantId: 'org-1', deepLink: 'x' },
        'org-1',
      ).status,
    ).toBe('invalido');
    expect(resolvePushTapData({}, 'org-1').status).toBe('invalido');
    expect(resolvePushTapData({ deepLink: 'birthhub360://crm?lead=rec-1' }, 'org-1')).toMatchObject(
      { status: 'ok', payload: { kind: 'lead' } },
    );
    expect(
      resolvePushTapData({ deepLink: 'birthhub360://crm?funnel=Negocio&lead=rec-1' }, 'org-1'),
    ).toMatchObject({ status: 'ok', payload: { kind: 'deal' } });
    expect(
      resolvePushTapData({ deepLink: 'birthhub360://crm360?lead=rec-1' }, 'org-1').status,
    ).toBe('invalido');
    expect(
      resolvePushTapData({ deepLink: 'birthhub360://contacts?contact=rec-1' }, 'org-1').status,
    ).toBe('invalido');
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildMobileDeepLinkUrl,
  buildPushDeepLinkPayload,
  parseLegacyPushDeepLink,
  payloadFromAlertDecision,
  toPushData,
  validatePushDeepLinkPayload,
} from '../../../src/features/notifications/push-deeplink/pushDeepLinkPayload.js';

/**
 * Payload de push p/ deep link mobile sem PII (68 Paco), sobre o contrato
 * da 84 Pia (#1572) e a entrega N77 (lead quente/tarefa).
 */
const TENANT = 'org-1';

describe('68 Paco — payload push {kind, recordId, tenantId} sem PII', () => {
  it('monta payload exato de lead quente e tarefa (N77 → kind da Pia)', () => {
    expect(
      payloadFromAlertDecision({
        type: 'hot_lead',
        status: 'dispatch',
        entity: 'lead',
        entityId: 'lead-42',
        organizationId: TENANT,
      }),
    ).toEqual({ kind: 'lead', recordId: 'lead-42', tenantId: TENANT });
    expect(
      payloadFromAlertDecision({
        type: 'task_overdue',
        status: 'dispatch',
        entity: 'activity',
        entityId: 'task_7',
        organizationId: TENANT,
      }),
    ).toEqual({ kind: 'task', recordId: 'task_7', tenantId: TENANT });
    // Deal no funil Negocio preserva kind deal (handler legado).
    expect(
      payloadFromAlertDecision({
        type: 'hot_lead',
        status: 'dispatch',
        entity: 'deal',
        entityId: 'deal-9',
        organizationId: TENANT,
      })?.kind,
    ).toBe('deal');
  });

  it('suppressed/not_urgent não geram payload; tipo/entidade sem destino lança', () => {
    expect(
      payloadFromAlertDecision({
        type: 'hot_lead',
        status: 'suppressed',
        entityId: 'lead-42',
        organizationId: TENANT,
      }),
    ).toBeNull();
    expect(
      payloadFromAlertDecision({
        type: 'task_due',
        status: 'not_urgent',
        entityId: 'task_7',
        organizationId: TENANT,
      }),
    ).toBeNull();
    expect(() =>
      payloadFromAlertDecision({ type: 'hot_lead', entity: 'contact', entityId: 'c-1', organizationId: TENANT }),
    ).toThrow();
    expect(() =>
      payloadFromAlertDecision({ type: 'desconhecido', entityId: 'x-1', organizationId: TENANT }),
    ).toThrow();
  });

  it('bloqueia PII no recordId: telefone, e-mail, nome com espaço, documento', () => {
    for (const recordId of ['+5516999998888', '5516999998888', '(16) 99999-8888', 'a@b.com', 'Maria Silva', '12345678901']) {
      expect(() => buildPushDeepLinkPayload({ kind: 'lead', recordId, tenantId: TENANT })).toThrow();
      expect(validatePushDeepLinkPayload({ kind: 'lead', recordId, tenantId: TENANT }, TENANT).status).not.toBe('ok');
    }
    // Erro do builder não ecoa o valor (log sem PII).
    try {
      buildPushDeepLinkPayload({ kind: 'lead', recordId: 'a@b.com', tenantId: TENANT });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('a@b.com');
    }
  });

  it('campo extra (phone/email/name/token) invalida — nunca é limpo em silêncio', () => {
    for (const extra of [{ phone: 'x' }, { email: 'x' }, { name: 'x' }, { token: 'x' }, { title: 'x' }]) {
      const payload = { kind: 'lead', recordId: 'lead-42', tenantId: TENANT, ...extra };
      expect(validatePushDeepLinkPayload(payload, TENANT)).toMatchObject({
        status: 'invalido',
        reason: 'campo-nao-permitido',
      });
      expect(() => buildPushDeepLinkPayload(payload)).toThrow();
    }
  });

  it('kind fora da allowlist da Pia não ganha destino inventado', () => {
    for (const kind of ['Alerta', 'Erro', 'hot_lead', 'contact', 'company', '']) {
      expect(validatePushDeepLinkPayload({ kind, recordId: 'lead-42', tenantId: TENANT }, TENANT)).toMatchObject({
        status: 'invalido',
        reason: 'kind-desconhecido',
      });
    }
  });

  it('tenant divergente bloqueia sem revelar registro, kind ou rota', () => {
    const result = validatePushDeepLinkPayload(
      { kind: 'lead', recordId: 'lead-42', tenantId: 'org-2' },
      TENANT,
    );
    expect(result).toMatchObject({ status: 'bloqueado', reason: 'outro-tenant', fallbackRoute: '/app' });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('lead-42');
    expect(serialized).not.toContain('pipeline');
    expect(serialized).not.toContain('org-2');
  });

  it('sem tenant de sessão ou sem tenant no payload bloqueia (fail-closed)', () => {
    expect(
      validatePushDeepLinkPayload({ kind: 'task', recordId: 'task_7', tenantId: TENANT }, null),
    ).toMatchObject({ status: 'bloqueado', reason: 'sem-tenant' });
    expect(validatePushDeepLinkPayload({ kind: 'task', recordId: 'task_7' }, TENANT).status).not.toBe('ok');
  });

  it('ok resolve aba/rota/deep link iguais ao contrato da Pia, URL sem tenant', () => {
    const result = validatePushDeepLinkPayload(
      { kind: 'conversation', recordId: 'conv-9', tenantId: TENANT },
      TENANT,
    );
    expect(result).toMatchObject({
      status: 'ok',
      tab: 'inbox',
      route: '/app/mobile/inbox/conv-9',
      deepLink: 'birthhub360://mobile/inbox/conv-9',
    });
    const url = buildMobileDeepLinkUrl({ kind: 'lead', recordId: 'lead-42', tenantId: TENANT });
    expect(url).toBe('birthhub360://mobile/pipeline/lead-42');
    expect(url).not.toContain(TENANT);
    expect(url).not.toContain('?');
  });

  it('toPushData entrega só os 3 campos como string (data FCM/APNS)', () => {
    expect(toPushData({ kind: 'task', recordId: 'task_7', tenantId: TENANT })).toEqual({
      kind: 'task',
      recordId: 'task_7',
      tenantId: TENANT,
    });
  });

  it('legado crm?lead= e activities?activity= mapeia sem chutar prefixo', () => {
    expect(parseLegacyPushDeepLink('birthhub360://crm?lead=lead-42', TENANT)).toMatchObject({
      status: 'ok',
      payload: { kind: 'lead', recordId: 'lead-42', tenantId: TENANT },
      route: '/app/mobile/pipeline/lead-42',
    });
    // funnel=Negocio é deal no handler legado — kind preservado.
    expect(parseLegacyPushDeepLink('birthhub360://crm?funnel=Negocio&lead=deal-9', TENANT)).toMatchObject({
      status: 'ok',
      payload: { kind: 'deal', recordId: 'deal-9', tenantId: TENANT },
    });
    expect(parseLegacyPushDeepLink('birthhub360://activities?activity=task_7', TENANT)).toMatchObject({
      status: 'ok',
      payload: { kind: 'task', recordId: 'task_7', tenantId: TENANT },
      route: '/app/mobile/tarefas/task_7',
    });
  });

  it('legado fora da forma exata é inválido: deal=, contacts, crm360, query proibida', () => {
    for (const url of [
      'birthhub360://crm?deal=deal-9',
      'birthhub360://contacts?contact=c-1',
      'birthhub360://crm360?lead=lead-42',
      'birthhub360://crm?lead=lead-42&tenantId=org-2',
      'birthhub360://crm?lead=lead-42&token=segredo',
      'birthhub360://activities?activity=task_7&email=a@b.com',
      'birthhub360://crm?funnel=Outro&lead=lead-42',
      'https://app.birthhub360.com.br/app/mobile/pipeline/lead-42',
      'crm?lead=lead-42',
    ]) {
      expect(parseLegacyPushDeepLink(url, TENANT).status, url).not.toBe('ok');
    }
  });

  it('legado com id PII ou sem tenant bloqueia sem ecoar o id', () => {
    const pii = parseLegacyPushDeepLink('birthhub360://crm?lead=%2B5516999998888', TENANT);
    expect(pii).toMatchObject({ status: 'bloqueado', reason: 'id-pii' });
    expect(JSON.stringify(pii)).not.toContain('999998888');
    expect(parseLegacyPushDeepLink('birthhub360://crm?lead=lead-42', null)).toMatchObject({
      status: 'bloqueado',
      reason: 'sem-tenant',
    });
  });

  it('entrada inválida e imutabilidade do payload emitido', () => {
    expect(validatePushDeepLinkPayload(null, TENANT)).toMatchObject({ status: 'invalido' });
    expect(validatePushDeepLinkPayload([], TENANT)).toMatchObject({ status: 'invalido' });
    const payload = buildPushDeepLinkPayload({ kind: 'lead', recordId: 'lead-42', tenantId: TENANT });
    expect(Object.isFrozen(payload)).toBe(true);
  });
});

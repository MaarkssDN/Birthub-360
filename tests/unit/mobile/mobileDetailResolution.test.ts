import { describe, expect, it, vi } from 'vitest';
import {
  buildMobileDetailRoute,
  classifyDetailLoadOutcome,
  createMobileSelectionHandlers,
  parseMobileDetailRoute,
  resolveMobileDeepLink,
  resolvePushPayload,
} from '../../../src/mobile/deeplinks/detailResolution.js';

/**
 * Seleção → detalhe e deep link mobile (84 Pia), sobre as abas da 31 Noa
 * (#1569). Espelho vitest do harness local (verificacao-local.mjs, 10/10).
 */
const TENANT = 'org-1';

describe('84 Pia — detalhe mobile a partir das abas da Noa', () => {
  it('monta detalhe exato de lead/tarefa/conversa', () => {
    expect(buildMobileDetailRoute('pipeline', 'lead-42', TENANT)).toMatchObject({
      status: 'ok',
      route: '/app/mobile/pipeline/lead-42',
    });
    expect(buildMobileDetailRoute('tarefas', 'task_7', TENANT)).toMatchObject({
      route: '/app/mobile/tarefas/task_7',
    });
    expect(buildMobileDetailRoute('inbox', 'conv-9', TENANT)).toMatchObject({
      route: '/app/mobile/inbox/conv-9',
    });
  });

  it('handlers só navegam em ok; telefone do inbox nunca vira rota', () => {
    const navigate = vi.fn();
    const handlers = createMobileSelectionHandlers({ sessionTenantId: TENANT, navigate });
    expect(handlers.onSelectDeal('lead-1').status).toBe('ok');
    expect(handlers.onSelectThread('+5516999998888')).toMatchObject({
      status: 'bloqueado',
      reason: 'id-pii',
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/app/mobile/pipeline/lead-1');
  });

  it('tenant fail-closed: sem sessão não resolve nem navega', () => {
    const navigate = vi.fn();
    const handlers = createMobileSelectionHandlers({ sessionTenantId: null, navigate });
    expect(handlers.onSelectTask('task-1')).toMatchObject({
      status: 'bloqueado',
      reason: 'sem-tenant',
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(resolvePushPayload({ kind: 'lead', recordId: 'lead-1', tenantId: 'org-2' }, TENANT))
      .toMatchObject({ status: 'bloqueado', reason: 'outro-tenant' });
  });

  it('não chuta prefixo: /app/crm360 e /api/crm360 são inválidos', () => {
    expect(parseMobileDetailRoute('/app/crm360/lead-1', TENANT).status).toBe('invalido');
    expect(
      resolveMobileDeepLink('https://app.birthhub360.com.br/api/crm360/leads/lead-1', TENANT)
        .status,
    ).toBe('invalido');
    expect(resolveMobileDeepLink('birthhub360://crm360/lead-1', TENANT).status).toBe('invalido');
  });

  it('deep link: universal link canônico, scheme mobile e legado do push', () => {
    expect(
      resolveMobileDeepLink('https://app.birthhub360.com.br/app/mobile/pipeline/lead-1', TENANT),
    ).toMatchObject({ route: '/app/mobile/pipeline/lead-1' });
    expect(resolveMobileDeepLink('birthhub360://mobile/inbox/conv-2', TENANT)).toMatchObject({
      route: '/app/mobile/inbox/conv-2',
    });
    expect(resolveMobileDeepLink('birthhub360://crm?lead=lead-3', TENANT)).toMatchObject({
      route: '/app/mobile/pipeline/lead-3',
    });
    expect(resolveMobileDeepLink('birthhub360://activities?activity=task-4', TENANT)).toMatchObject({
      route: '/app/mobile/tarefas/task-4',
    });
    expect(
      resolveMobileDeepLink('https://evil.example/app/mobile/pipeline/lead-1', TENANT).status,
    ).toBe('invalido');
    expect(
      resolveMobileDeepLink('birthhub360://crm?lead=lead-3&tenantId=org-2', TENANT).status,
    ).toBe('invalido');
  });

  it('estado honesto do detalhe: 404/403/401/cross-tenant/retry/ok', () => {
    expect(classifyDetailLoadOutcome({ sessionTenantId: TENANT, httpStatus: 404 }).state).toBe(
      'nao-encontrado',
    );
    expect(classifyDetailLoadOutcome({ sessionTenantId: TENANT, httpStatus: 403 }).state).toBe(
      'sem-permissao',
    );
    expect(
      classifyDetailLoadOutcome({ sessionTenantId: TENANT, httpStatus: 200, recordTenantId: 'org-2' }),
    ).toMatchObject({ state: 'nao-encontrado', revealRecord: false });
    expect(classifyDetailLoadOutcome({ sessionTenantId: TENANT, httpStatus: 503 })).toMatchObject({
      state: 'erro-retry',
      canRetry: true,
    });
    expect(
      classifyDetailLoadOutcome({ sessionTenantId: TENANT, httpStatus: 200, recordTenantId: TENANT }),
    ).toMatchObject({ state: 'ok', revealRecord: true });
  });
});

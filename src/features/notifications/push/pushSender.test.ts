import { describe, expect, it, vi } from 'vitest';

// pushDevice.service importa o client Prisma (gerado na integração); aqui as
// dependências são falsas, então o client não precisa existir.
vi.mock('../../../lib/prisma.js', () => ({ prisma: {} }));

import type { FcmSendResult } from './fcmSender.js';
import { planPushDispatch } from './pushDispatch.js';
import {
  executePushDispatch,
  isPushProviderConfigured,
  type PushSenderDeps,
} from './pushSender.service.js';

/**
 * Integração plano → sender (OP-005, Paco 68): sender falso, sem rede e sem
 * credencial. Prova a ligação e os estados honestos, não envio real.
 */

function readyPlan() {
  return planPushDispatch({
    organizationId: 'org-1',
    userId: 'user-1',
    notificationId: 'notif-1',
    title: 'Lead novo',
    body: 'Um lead entrou no funil.',
    entity: 'lead',
    entityId: 'lead-1',
    unreadCount: 3,
    devices: [
      { id: 'dev-android', platform: 'android' },
      { id: 'dev-morto', platform: 'android' },
      { id: 'dev-ios', platform: 'ios' },
      { id: 'dev-sem-token', platform: 'android' },
    ] as never,
    providerConfigured: true,
  });
}

function fakeDeps(sendImpl: (token: string) => Promise<FcmSendResult>): PushSenderDeps {
  return {
    sender: { send: vi.fn((input) => sendImpl(input.deviceToken)) },
    resolveTokens: vi.fn(async () => [
      { deviceId: 'dev-android', platform: 'android', token: 'token-android-valido-123456' },
      { deviceId: 'dev-morto', platform: 'android', token: 'token-morto-123456789012' },
      { deviceId: 'dev-ios', platform: 'ios', token: 'token-ios-12345678901234' },
    ]),
    pruneDevice: vi.fn(async () => true),
  };
}

describe('executePushDispatch (OP-005)', () => {
  it('entrega com recibo, poda token morto, iOS unsupported e sem-token pulado', async () => {
    const deps = fakeDeps(async (token) =>
      token.startsWith('token-morto')
        ? { delivered: false, state: 'invalid_token', providerCode: 'UNREGISTERED' }
        : { delivered: true, messageId: 'projects/p/messages/1' },
    );
    const execution = await executePushDispatch(
      { organizationId: 'org-1', userId: 'user-1', plan: readyPlan(), duplicate: false },
      deps,
    );
    expect(execution.state).toBe('executed');
    expect(execution.delivered).toBe(true);
    expect(execution.deliveredCount).toBe(1);
    expect(execution.prunedCount).toBe(1);
    expect(execution.unsupportedCount).toBe(1);
    expect(execution.skippedCount).toBe(1);
    expect(deps.pruneDevice).toHaveBeenCalledWith('org-1', 'user-1', 'dev-morto');
    // Token nunca sai no resultado.
    expect(JSON.stringify(execution)).not.toContain('token-android');
    // Payload do plano (lock screen genérico sem consentimento) vai ao sender.
    const sent = (deps.sender.send as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(sent.title).toBe('BirthHub 360');
    // Data só {kind, recordId, tenantId}: sem deepLink/entity/badge/PII.
    expect(sent.data).toEqual({ kind: 'lead', recordId: 'lead-1', tenantId: 'org-1' });
  });

  it('duplicado não reenvia (idempotência do log)', async () => {
    const deps = fakeDeps(async () => ({ delivered: true, messageId: 'm1' }));
    const execution = await executePushDispatch(
      { organizationId: 'org-1', userId: 'user-1', plan: readyPlan(), duplicate: true },
      deps,
    );
    expect(execution.state).toBe('duplicate_not_dispatched');
    expect(execution.delivered).toBe(false);
    expect(deps.sender.send).not.toHaveBeenCalled();
  });

  it('plano não-ready não executa (sem provedor/sem aparelho)', async () => {
    const plan = planPushDispatch({
      organizationId: 'org-1',
      userId: 'user-1',
      notificationId: null,
      title: 'Oi',
      body: 'Corpo',
      devices: [{ id: 'dev-1', platform: 'android' }] as never,
      providerConfigured: false,
    });
    const deps = fakeDeps(async () => ({ delivered: true, messageId: 'm1' }));
    const execution = await executePushDispatch(
      { organizationId: 'org-1', userId: 'user-1', plan },
      deps,
    );
    expect(execution.state).toBe('not_dispatched');
    expect(execution.planState).toBe('provider_not_configured');
    expect(deps.sender.send).not.toHaveBeenCalled();
  });

  it('sem credencial: provider_not_configured por aparelho, sem poda', async () => {
    const deps = fakeDeps(async () => ({
      delivered: false,
      state: 'provider_not_configured',
      providerCode: 'NO_CONFIG',
    }));
    const execution = await executePushDispatch(
      { organizationId: 'org-1', userId: 'user-1', plan: readyPlan() },
      deps,
    );
    expect(execution.delivered).toBe(false);
    expect(execution.failedCount).toBe(2);
    expect(deps.pruneDevice).not.toHaveBeenCalled();
  });

  it('isPushProviderConfigured só com as três variáveis FCM', () => {
    expect(isPushProviderConfigured({})).toBe(false);
    expect(isPushProviderConfigured({ FCM_PROJECT_ID: 'p' })).toBe(false);
    expect(
      isPushProviderConfigured({
        FCM_PROJECT_ID: 'p',
        FCM_CLIENT_EMAIL: 'sa@p.iam.gserviceaccount.com',
        FCM_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----',
      }),
    ).toBe(true);
  });
});

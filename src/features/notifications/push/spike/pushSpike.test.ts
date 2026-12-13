/**
 * Spike Web Push — cenários sintéticos S5–S10 executáveis sem dispositivo.
 * S1–S4 (aparelho real, app fechado) ficam NÃO EXECUTADOS neste spike local.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  SpikePushStore,
  buildPayload,
  dispatchPush,
  generateTestVapidKeys,
  handlePushEvent,
  loadVapidConfig,
  resolveClickUrl,
  subscribeWithExplicitConsent,
  type PushSender,
} from './pushSpike.js';

const sub = (id: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/sintetico-${id}`,
  keys: { p256dh: 'chave-sintetica', auth: 'auth-sintetico' },
});

function storeWith(org = 'org-a', user = 'user-a', id = '1') {
  const store = new SpikePushStore();
  store.subscribe({ organizationId: org, userId: user, consentExplicit: true, subscription: sub(id) });
  return store;
}

describe('spike web-push (sintético)', () => {
  it('S5: sem consentimento explícito não assina (servidor e cliente)', async () => {
    const store = new SpikePushStore();
    expect(() =>
      store.subscribe({ organizationId: 'org-a', userId: 'u', consentExplicit: false, subscription: sub('x') }),
    ).toThrow('consentimento');
    const subscribe = vi.fn();
    await expect(
      subscribeWithExplicitConsent({
        consentExplicit: false,
        registration: { pushManager: { subscribe } },
        vapidPublicKey: 'k',
      }),
    ).rejects.toThrow('consentimento');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('S6: revogação pelo dono para o envio; terceiro não revoga', async () => {
    const store = storeWith();
    expect(store.revoke('org-b', 'user-b', sub('1').endpoint)).toBe(false);
    expect(store.revoke('org-a', 'user-a', sub('1').endpoint)).toBe(true);
    const sender = vi.fn<PushSender>(async () => undefined);
    const result = await dispatchPush(store, sender, {
      organizationId: 'org-a', userId: 'user-a', notificationId: 'n1', kind: 'Info',
    });
    expect(result.sent).toBe(0);
    expect(sender).not.toHaveBeenCalled();
  });

  it('S7: 410 revoga subscription morta sem lançar; 500 só conta falha', async () => {
    const store = storeWith();
    store.subscribe({ organizationId: 'org-a', userId: 'user-a', consentExplicit: true, subscription: sub('2') });
    const sender: PushSender = async (subscription) => {
      throw Object.assign(new Error('gone'), {
        statusCode: subscription.endpoint.endsWith('-1') ? 410 : 500,
      });
    };
    const result = await dispatchPush(store, sender, {
      organizationId: 'org-a', userId: 'user-a', notificationId: 'n1', kind: 'Info',
    });
    expect(result).toMatchObject({ sent: 0, revoked: 1, failed: 1 });
    expect(store.activeFor('org-a', 'user-a')).toHaveLength(1);
  });

  it('S8: isolamento por organização e por usuário', async () => {
    const store = storeWith('org-a', 'user-a', 'a');
    store.subscribe({ organizationId: 'org-b', userId: 'user-b', consentExplicit: true, subscription: sub('b') });
    const seen: string[] = [];
    const sender: PushSender = async (subscription) => { seen.push(subscription.endpoint); };
    await dispatchPush(store, sender, {
      organizationId: 'org-a', userId: null, notificationId: 'n1', kind: 'Info',
    });
    expect(seen).toEqual([sub('a').endpoint]);
  });

  it('S9: logout revoga tudo do usuário; novo dono reamarra o endpoint', async () => {
    const store = storeWith();
    expect(store.revokeAllForUser('org-a', 'user-a')).toBe(1);
    expect(store.activeFor('org-a', 'user-a')).toHaveLength(0);
    store.subscribe({ organizationId: 'org-a', userId: 'user-novo', consentExplicit: true, subscription: sub('1') });
    expect(store.activeFor('org-a', 'user-a')).toHaveLength(0);
    expect(store.activeFor('org-a', 'user-novo')).toHaveLength(1);
  });

  it('S10: payload sem dado de cliente, deep-link interno e latência do fake', async () => {
    const payload = buildPayload({ notificationId: 'n1', kind: 'Info', url: 'https://externo.example/x' });
    expect(payload).toEqual({
      notificationId: 'n1',
      kind: 'Info',
      title: 'Birth Hub 360',
      body: 'Você tem uma nova notificação.',
      url: '/app',
    });
    expect(JSON.stringify(payload)).not.toMatch(/lead|cliente|telefone|email/i);
    const store = storeWith();
    const start = performance.now();
    const result = await dispatchPush(store, async () => undefined, {
      organizationId: 'org-a', userId: 'user-a', notificationId: 'n1', kind: 'Info', url: '/app/crm',
    });
    expect(result.sent).toBe(1);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('anti-SSRF: endpoint fora da allowlist é recusado', () => {
    const store = new SpikePushStore();
    expect(() =>
      store.subscribe({
        organizationId: 'org-a', userId: 'u', consentExplicit: true,
        subscription: { endpoint: 'https://169.254.169.254/latest', keys: sub('x').keys },
      }),
    ).toThrow('não permitido');
  });

  it('broadcast respeita opt-in e teto', async () => {
    const store = new SpikePushStore();
    for (const id of ['1', '2', '3']) {
      store.subscribe({ organizationId: 'org-a', userId: `user-${id}`, consentExplicit: true, subscription: sub(id) });
    }
    store.setPreference('org-a', 'user-3', false);
    const result = await dispatchPush(store, async () => undefined, {
      organizationId: 'org-a', userId: null, notificationId: 'n1', kind: 'Info', cap: 1,
    });
    expect(result).toMatchObject({ sent: 1, skippedOverCap: 1 });
  });

  it('VAPID: config fail-closed e chaves de teste no formato esperado', () => {
    expect(loadVapidConfig({})).toBeNull();
    const keys = generateTestVapidKeys();
    expect(Buffer.from(keys.publicKey, 'base64url')).toHaveLength(65);
    expect(Buffer.from(keys.privateKey, 'base64url')).toHaveLength(32);
    expect(
      loadVapidConfig({
        VAPID_PUBLIC_KEY: keys.publicKey,
        VAPID_PRIVATE_KEY: keys.privateKey,
        VAPID_SUBJECT: 'mailto:spike@example.invalid',
      }),
    ).not.toBeNull();
  });

  it('SW: todo push mostra notificação; clique só abre rota interna', async () => {
    const showNotification = vi.fn(async () => undefined);
    await handlePushEvent(
      { data: { json: () => ({ title: 'Birth Hub 360', body: 'x', url: '//externo.example' }) } },
      { showNotification },
    );
    expect(showNotification).toHaveBeenCalledWith('Birth Hub 360', {
      body: 'x', data: { url: '/app' },
    });
    expect(resolveClickUrl('/app/crm')).toBe('/app/crm');
    expect(resolveClickUrl('https://externo.example')).toBe('/app');
  });
});

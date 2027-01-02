import { describe, expect, it } from 'vitest';
// @ts-expect-error script .mjs do spike, sem tipos
import { hashEndpoint, montarPayload, validarAssinatura } from './sendTestPush.mjs';

describe('sendTestPush (homologação S1/S2)', () => {
  it('payload genérico, sem dado de cliente, com sentAt p/ latência', () => {
    const p = montarPayload(new Date('2026-12-13T12:00:00Z'));
    expect(p).toEqual({
      title: 'Birth Hub 360',
      body: 'Você tem uma nova notificação.',
      url: '/app',
      sentAt: '2026-12-13T12:00:00.000Z',
    });
  });

  it('valida assinatura e mascara endpoint por hash', () => {
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'x', auth: 'y' } };
    expect(validarAssinatura(sub)).toBe(sub);
    expect(() => validarAssinatura({ endpoint: 'http://inseguro' })).toThrow('endpoint https');
    expect(hashEndpoint(sub.endpoint)).toHaveLength(12);
    expect(hashEndpoint(sub.endpoint)).not.toContain('fcm');
  });
});

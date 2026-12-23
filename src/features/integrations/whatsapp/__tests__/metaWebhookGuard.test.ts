import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

const claimMock = vi.fn(async () => 'fresh' as const);
vi.mock('../../../../shared/security/webhookReplayGuard.js', () => ({
  claimWebhookDelivery: (...args: unknown[]) => claimMock(...(args as [])),
  webhookDeliveryFingerprint: (...parts: string[]) => parts.join(':'),
}));

const { verifyMetaWhatsAppSignature, claimMetaWhatsAppDelivery } = await import(
  '../metaWebhookGuard.js'
);

describe('verifyMetaWhatsAppSignature — fail-closed', () => {
  const secret = 'app-secret-teste';
  const body = '{"entry":[]}';
  const sig = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  it('aceita assinatura válida sobre o corpo cru', () => {
    expect(verifyMetaWhatsAppSignature(body, sig, secret)).toBe(true);
  });
  it('rejeita sem secret, sem header, formato errado e corpo adulterado', () => {
    expect(verifyMetaWhatsAppSignature(body, sig, undefined)).toBe(false);
    expect(verifyMetaWhatsAppSignature(body, undefined, secret)).toBe(false);
    expect(verifyMetaWhatsAppSignature(body, 'sha1=abc', secret)).toBe(false);
    expect(verifyMetaWhatsAppSignature('{"entry":[1]}', sig, secret)).toBe(false);
  });
});

describe('claimMetaWhatsAppDelivery — tenant no fingerprint', () => {
  it('namespace e fingerprint incluem organizationId', async () => {
    await claimMetaWhatsAppDelivery({
      organizationId: 'org-1',
      eventId: 'wamid.1',
      signatureHeader: 'sha256=abc',
    });
    expect(claimMock).toHaveBeenCalledWith(
      'meta-whatsapp:org-1',
      'meta-whatsapp:org-1:wamid.1:sha256=abc',
    );
  });
  it('entrada incompleta não reivindica (unavailable = caller responde 503)', async () => {
    claimMock.mockClear();
    await expect(
      claimMetaWhatsAppDelivery({ organizationId: '', eventId: 'x', signatureHeader: 'y' }),
    ).resolves.toBe('unavailable');
    expect(claimMock).not.toHaveBeenCalled();
  });
});

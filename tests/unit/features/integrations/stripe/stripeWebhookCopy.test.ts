import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  cleanStripeWebhookCopyText,
  isValidStripeSignature,
  normalizeStripeWebhookEvent,
} from '@/features/integrations/stripe/stripe.helpers';

const SECRET = 'whsec_test_segredo';
const nowMs = 1_700_000_000_000;
const nowSeconds = nowMs / 1000;

describe('stripe webhook copy artifacts', () => {
  it('limpa connectionId/evento em variante e só-invisível vale ausente', () => {
    expect(cleanStripeWebhookCopyText('ｃｏｎｎ-１\ufeff')).toBe('conn-1');
    expect(cleanStripeWebhookCopyText('\u200b\ufeff')).toBe('');
    expect(
      normalizeStripeWebhookEvent({
        id: 'ｅｖｔ＿１\u200b',
        type: 'ｐａｙｍｅｎｔ＿ｉｎｔｅｎｔ．ｓｕｃｃｅｅｄｅｄ',
        data: { object: { id: 'ｐｉ＿１' } },
      }),
    ).toEqual({ id: 'evt_1', type: 'payment_intent.succeeded', paymentIntentId: 'pi_1' });
    expect(normalizeStripeWebhookEvent({ id: '\u200b', type: '\ufeff' })).toEqual({
      id: '',
      type: '',
      paymentIntentId: null,
    });
  });

  it('segredo legado em variante valida a assinatura real', () => {
    const payload = JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' });
    const v1 = createHmac('sha256', SECRET).update(`${nowSeconds}.${payload}`).digest('hex');
    expect(
      isValidStripeSignature({
        rawBody: Buffer.from(payload),
        signatureHeader: `t=${nowSeconds},v1=${v1}`,
        secret: 'ｗｈｓｅｃ＿ｔｅｓｔ＿ｓｅｇｒｅｄｏ\u200b',
        nowMs,
      }),
    ).toBe(true);
  });

  it('header com chave/timestamp/v1 em variante casa a forma limpa', () => {
    const payload = JSON.stringify({ id: 'evt_1' });
    const v1 = createHmac('sha256', SECRET).update(`${nowSeconds}.${payload}`).digest('hex');
    const fw = (s: string) =>
      s.replace(/[0-9a-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
    expect(
      isValidStripeSignature({
        rawBody: Buffer.from(payload),
        signatureHeader: `${fw('t')}=${fw(String(nowSeconds))},${fw('v1')}=${fw(v1)}`,
        secret: SECRET,
        nowMs,
      }),
    ).toBe(true);
  });

  it('segredo só-invisível nunca valida', () => {
    const payload = '{}';
    const v1 = createHmac('sha256', '\u200b').update(`${nowSeconds}.${payload}`).digest('hex');
    expect(
      isValidStripeSignature({
        rawBody: Buffer.from(payload),
        signatureHeader: `t=${nowSeconds},v1=${v1}`,
        secret: '\u200b',
        nowMs,
      }),
    ).toBe(false);
  });
});

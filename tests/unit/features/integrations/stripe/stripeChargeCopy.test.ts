import { beforeEach, describe, expect, it, vi } from 'vitest';

let stripeStore: Array<Record<string, unknown>> = [];
const findFirstStripeMock = vi.fn((args: { where: { id: string; organizationId: string } }) =>
  Promise.resolve(
    stripeStore.find(
      (c) => c.id === args.where.id && c.organizationId === args.where.organizationId,
    ) ?? null,
  ),
);
vi.mock('@/lib/prisma', () => ({
  prisma: {
    stripeConnection: {
      findFirst: (...args: [{ where: { id: string; organizationId: string } }]) =>
        findFirstStripeMock(...args),
    },
  },
}));
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: { log: vi.fn() } }));
const fetchWithTimeoutMock = vi.fn();
vi.mock('@/lib/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/http')>()),
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
}));

import { createStripeCharge, getStripeCharge } from '@/features/integrations/stripe/stripe.service';

function jsonResponse(status: number, body: Record<string, unknown>) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  vi.clearAllMocks();
  stripeStore = [
    { id: 'conn-1', organizationId: 'org-1', secretKey: 'sk_test_x', webhookSecret: null, label: 'Stripe', createdAt: new Date() },
  ];
});

describe('cobrança Stripe sem artefato de cópia', () => {
  it('tenant/conexão/moeda/e-mail/idempotência em variante cobram na forma limpa', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { id: 'pi_123', amount: 1000, currency: 'brl', status: 'requires_payment_method', created: 1766000000 }),
    );
    const charge = await createStripeCharge('ｏｒｇ-１\ufeff', 'ｃｏｎｎ-１', {
      amountCents: '１０００' as unknown as number,
      currency: 'ＢＲＬ\u200b',
      customerEmail: 'Ｃｌｉｅｎｔｅ@Exemplo.com\u200b',
      description: '\u200b\ufeff',
      paymentMethodId: 'ｐｍ_１２３',
      idempotencyKey: 'ｔｅｎｔａｔｉｖａ-１\u200b',
    });
    expect(charge.paymentId).toBe('pi_123');
    const [, init] = fetchWithTimeoutMock.mock.calls[0] as [string, { headers: Record<string, string>; body: URLSearchParams }];
    expect(init.headers['Idempotency-Key']).toBe('tentativa-1');
    expect(init.body.get('amount')).toBe('1000');
    expect(init.body.get('currency')).toBe('brl');
    expect(init.body.get('receipt_email')).toBe('cliente@exemplo.com');
    expect(init.body.get('description')).toBeNull();
    expect(init.body.get('payment_method')).toBe('pm_123');
  });

  it('idempotência só-invisível é recusada sem cobrar', async () => {
    await expect(
      createStripeCharge('org-1', 'conn-1', {
        amountCents: 1000, currency: 'brl', customerEmail: 'a@b.com', idempotencyKey: '\u200b\ufeff',
      }),
    ).rejects.toThrow(/idempotencyKey é obrigatório/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('consulta paymentId em variante e resposta legada limpa', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, { id: 'ｐｉ_９９９', amount: '２５００', currency: 'ｂｒｌ', status: 'ｓｕｃｃｅｅｄｅｄ', created: '１７６６００００００' }),
    );
    const charge = await getStripeCharge('ｏｒｇ-１', 'ｃｏｎｎ-１', 'ｐｉ_９９９\u200b');
    expect(fetchWithTimeoutMock.mock.calls[0][0]).toContain('/v1/payment_intents/pi_999');
    expect(charge).toMatchObject({ paymentId: 'pi_999', amountCents: 2500, currency: 'BRL', status: 'succeeded' });
  });
});

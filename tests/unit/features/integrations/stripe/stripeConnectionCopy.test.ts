import { beforeEach, describe, expect, it, vi } from 'vitest';

let stripeStore: Array<Record<string, unknown>> = [];
const createStripeMock = vi.fn((args: { data: Record<string, unknown> }) => {
  const record = { id: `stripe-${stripeStore.length + 1}`, webhookSecret: null, createdAt: new Date(), ...args.data };
  stripeStore.push(record);
  return Promise.resolve(record);
});
const findManyStripeMock = vi.fn((args: { where: { organizationId: string } }) =>
  Promise.resolve(stripeStore.filter((c) => c.organizationId === args.where.organizationId)),
);
const findFirstStripeMock = vi.fn((args: { where: { id: string; organizationId: string } }) =>
  Promise.resolve(
    stripeStore.find((c) => c.id === args.where.id && c.organizationId === args.where.organizationId) ?? null,
  ),
);
const updateStripeMock = vi.fn((args: { where: { id: string }; data: Record<string, unknown> }) => {
  const idx = stripeStore.findIndex((c) => c.id === args.where.id);
  if (idx === -1) return Promise.resolve(null);
  stripeStore[idx] = { ...stripeStore[idx], ...args.data };
  return Promise.resolve(stripeStore[idx]);
});
const deleteManyStripeMock = vi.fn((args: { where: { id: string; organizationId: string } }) => {
  const before = stripeStore.length;
  stripeStore = stripeStore.filter(
    (c) => !(c.id === args.where.id && c.organizationId === args.where.organizationId),
  );
  return Promise.resolve({ count: before - stripeStore.length });
});
vi.mock('@/lib/prisma', () => ({
  prisma: {
    stripeConnection: {
      create: (...args: [{ data: Record<string, unknown> }]) => createStripeMock(...args),
      findMany: (...args: [{ where: { organizationId: string } }]) => findManyStripeMock(...args),
      findFirst: (...args: [{ where: { id: string; organizationId: string } }]) => findFirstStripeMock(...args),
      update: (...args: [{ where: { id: string }; data: Record<string, unknown> }]) => updateStripeMock(...args),
      deleteMany: (...args: [{ where: { id: string; organizationId: string } }]) => deleteManyStripeMock(...args),
    },
  },
}));
const auditLogMock = vi.fn();
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: { log: (...args: unknown[]) => auditLogMock(...args) } }));
const fetchWithTimeoutMock = vi.fn();
vi.mock('@/lib/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/http')>()),
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
}));

import {
  connectStripe,
  disconnectStripe,
  listStripeConnections,
  setStripeWebhookSecret,
  testStripeConnection,
} from '@/features/integrations/stripe/stripe.service';

function jsonResponse(status: number, body: Record<string, unknown>) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  vi.clearAllMocks();
  stripeStore = [
    { id: 'conn-1', organizationId: 'org-1', secretKey: 'sk_test_x', webhookSecret: null, label: 'Stripe', createdAt: new Date() },
  ];
});

describe('gestão de conexão Stripe sem artefato de cópia', () => {
  it('conecta com tenant/label/chave em variante na forma limpa', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe('ｏｒｇ-１\ufeff', {
      label: 'Ｃｏｎｔａ\u200b principal',
      secretKey: 'ｓｋ_ｔｅｓｔ_ａｂｃ１２３\u200b',
    });
    const [, init] = fetchWithTimeoutMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(init.headers.Authorization).toBe('Bearer sk_test_abc123');
    expect(stripeStore.at(-1)).toMatchObject({ organizationId: 'org-1', label: 'Conta principal', secretKey: 'sk_test_abc123' });
    expect(conn).toMatchObject({ label: 'Conta principal', secretKeyLast4: 'c123', hasWebhookSecret: false });
  });

  it('lista legado em variante limpo, deduplica e segredo só-invisível não conta', async () => {
    stripeStore = [
      { id: 'ｃｏｎｎ-１', organizationId: 'org-1', secretKey: 'ｓｋ_ｔｅｓｔ_ｘｙｚ９', webhookSecret: '\u200b\ufeff', label: '\u200b', createdAt: new Date() },
      { id: 'conn-1', organizationId: 'org-1', secretKey: 'sk_test_xyz9', webhookSecret: 'whsec_ok', label: 'Stripe', createdAt: new Date() },
    ];
    const list = await listStripeConnections('ｏｒｇ-１');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'conn-1', label: 'Stripe', secretKeyLast4: 'xyz9', hasWebhookSecret: false });
    expect(list[0].webhookReceiverUrl).toContain('/api/integrations/stripe/webhook/conn-1');
  });

  it('testa, grava webhook-secret e desconecta com ids em variante', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    await expect(testStripeConnection('ｏｒｇ-１', 'ｃｏｎｎ-１\u200b')).resolves.toMatchObject({ success: true });

    const updated = await setStripeWebhookSecret('ｏｒｇ-１', 'ｃｏｎｎ-１', 'ｗｈｓｅｃ_ａｂｃ１２３\u200b');
    expect(updated.hasWebhookSecret).toBe(true);
    expect(stripeStore[0].webhookSecret).toBe('whsec_abc123');
    expect(auditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'conn-1', tenantId: 'org-1' }),
    );

    await disconnectStripe('ｏｒｇ-１\ufeff', 'ｃｏｎｎ-１');
    expect(stripeStore).toHaveLength(0);
  });

  it('só-invisível é ausente sem consultar, persistir ou apagar fantasma', async () => {
    await expect(connectStripe('\u200b\ufeff', { secretKey: 'sk_test_x' })).rejects.toThrow();
    await expect(connectStripe('org-1', { secretKey: '\u200b\ufeff' })).rejects.toThrow(/chave secreta/);
    await expect(listStripeConnections('\u200b')).resolves.toEqual([]);
    await expect(testStripeConnection('org-1', '\u200b')).rejects.toThrow(/não encontrada/);
    await expect(setStripeWebhookSecret('org-1', 'conn-1', 'whsec_\u200b')).rejects.toThrow(/whsec_/);
    await disconnectStripe('\u200b', 'conn-1');
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
    expect(createStripeMock).not.toHaveBeenCalled();
    expect(findManyStripeMock).not.toHaveBeenCalled();
    expect(deleteManyStripeMock).not.toHaveBeenCalled();
    expect(stripeStore).toHaveLength(1);
  });
});

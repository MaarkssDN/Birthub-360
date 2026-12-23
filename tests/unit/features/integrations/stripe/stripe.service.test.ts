/**
 * Stripe: honestidade sobre criação de cobrança real — connectStripe só persiste depois de validar
 * a secretKey de verdade contra a API (GET /v1/balance); createStripeCharge nunca inventa um
 * status "succeeded" que a Stripe não confirmou. Mesma classe de garantia de threecx.service.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let stripeStore: Array<Record<string, unknown>> = [];
const createStripeMock = vi.fn((args: { data: Record<string, unknown> }) => {
  const record = { id: `stripe-${stripeStore.length + 1}`, createdAt: new Date(), ...args.data };
  stripeStore.push(record);
  return Promise.resolve(record);
});
const findFirstStripeMock = vi.fn((args: { where: { id: string; organizationId: string } }) => {
  return Promise.resolve(
    stripeStore.find((c) => c.id === args.where.id && c.organizationId === args.where.organizationId) ??
      null,
  );
});
const updateStripeMock = vi.fn(
  (args: { where: { id: string }; data: Record<string, unknown> }) => {
    const idx = stripeStore.findIndex((c) => c.id === args.where.id);
    if (idx === -1) return Promise.resolve(null);
    stripeStore[idx] = { ...stripeStore[idx], ...args.data };
    return Promise.resolve(stripeStore[idx]);
  },
);

vi.mock('@/lib/prisma', () => ({
  prisma: {
    stripeConnection: {
      create: (...args: [{ data: Record<string, unknown> }]) => createStripeMock(...args),
      findFirst: (...args: [{ where: { id: string; organizationId: string } }]) =>
        findFirstStripeMock(...args),
      findMany: () => Promise.resolve(stripeStore),
      update: (...args: [{ where: { id: string }; data: Record<string, unknown> }]) =>
        updateStripeMock(...args),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

const auditLogMock = vi.fn();
vi.mock('@/lib/audit/audit.service', () => ({
  AuditService: { log: (...args: unknown[]) => auditLogMock(...args) },
}));

const fetchWithTimeoutMock = vi.fn();
vi.mock('@/lib/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/http')>()),
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
}));

import {
  connectStripe,
  createStripeCharge,
  disconnectStripe,
  getStripeCharge,
  setStripeWebhookSecret,
  testStripeConnection,
} from '@/features/integrations/stripe/stripe.service';

const ORG_ID = 'org-stripe-test';

function jsonResponse(status: number, body: Record<string, unknown>) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  vi.clearAllMocks();
  stripeStore = [];
});

describe('connectStripe', () => {
  it('recusa e não persiste quando a secretKey é inválida', async () => {
    fetchWithTimeoutMock.mockResolvedValue(
      jsonResponse(401, { error: { message: 'Invalid API Key provided' } }),
    );

    await expect(connectStripe(ORG_ID, { secretKey: 'sk_test_invalid' })).rejects.toThrow(
      /Chave secreta do Stripe inválida/,
    );
    expect(stripeStore).toHaveLength(0);
  });

  it('persiste quando a secretKey é validada com sucesso contra /v1/balance', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { object: 'balance' }));

    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    expect(conn.secretKeyLast4).toBe('d123');
    // BILLING-007: toda conexão nova já expõe onde cadastrar o webhook no Dashboard da Stripe,
    // e honestamente reporta que nenhum segredo de assinatura foi configurado ainda.
    expect(conn.webhookReceiverUrl).toContain(`/api/integrations/stripe/webhook/${conn.id}`);
    expect(conn.hasWebhookSecret).toBe(false);
    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.stripe.com/v1/balance',
      expect.objectContaining({ method: 'GET' }),
      expect.any(Number),
      ['api.stripe.com'],
    );
  });
});

describe('setStripeWebhookSecret — BILLING-007: segredo de assinatura do webhook de entrada', () => {
  it('recusa um valor que não tem o formato "whsec_..." da Stripe', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    await expect(setStripeWebhookSecret(ORG_ID, conn.id, 'segredo-qualquer')).rejects.toThrow(
      /whsec_/,
    );
    expect(updateStripeMock).not.toHaveBeenCalled();
  });

  it('recusa quando a conexão não existe para esta organização', async () => {
    await expect(
      setStripeWebhookSecret(ORG_ID, 'conn-inexistente', 'whsec_abc123'),
    ).rejects.toThrow(/não encontrada/);
  });

  it('persiste o segredo e passa a reportar hasWebhookSecret: true', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    expect(conn.hasWebhookSecret).toBe(false);

    const updated = await setStripeWebhookSecret(ORG_ID, conn.id, 'whsec_test_abc123');

    expect(updated.hasWebhookSecret).toBe(true);
    expect(auditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ entity: 'StripeConnection', entityId: conn.id, tenantId: ORG_ID }),
    );
  });
});

describe('createStripeCharge — honestidade sobre status real (nunca inventa "succeeded")', () => {
  it('devolve o status real reportado pela Stripe, mesmo quando não é "succeeded"', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'pi_123',
        amount: 49900,
        currency: 'brl',
        status: 'requires_payment_method',
        created: 1700000000,
      }),
    );

    const charge = await createStripeCharge(ORG_ID, conn.id, {
      amountCents: 49900,
      currency: 'BRL',
      customerEmail: 'financeiro@cliente.com',
      idempotencyKey: 'attempt-1',
    });

    expect(charge.status).toBe('requires_payment_method');
    expect(charge.paymentId).toBe('pi_123');
  });

  it('propaga o erro real da Stripe em vez de fingir sucesso', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(402, { error: { message: 'Your card was declined.' } }),
    );

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'attempt-2',
      }),
    ).rejects.toThrow(/card was declined/);
  });

  it('rejeita valor não-positivo antes de qualquer chamada de rede', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 0,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'attempt-3',
      }),
    ).rejects.toThrow(/maior que zero/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });
});

describe('createStripeCharge — INTEGRATION-001: chave de idempotência (evita cobrança duplicada em retry)', () => {
  it('rejeita a criação da cobrança quando idempotencyKey não é informado, sem chamar a Stripe', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        // @ts-expect-error — testando exatamente a omissão do campo obrigatório
        idempotencyKey: undefined,
      }),
    ).rejects.toThrow(/idempotencyKey é obrigatório/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('rejeita string vazia/só espaços do mesmo jeito que ausência do campo', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: '   ',
      }),
    ).rejects.toThrow(/idempotencyKey é obrigatório/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('envia o header Idempotency-Key para a Stripe com o valor exato passado pelo chamador', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'pi_abc',
        amount: 1000,
        currency: 'brl',
        status: 'requires_payment_method',
        created: 1700000000,
      }),
    );

    await createStripeCharge(ORG_ID, conn.id, {
      amountCents: 1000,
      currency: 'BRL',
      customerEmail: 'a@b.com',
      idempotencyKey: 'charge-attempt-stable-id',
    });

    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.stripe.com/v1/payment_intents',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Idempotency-Key': 'charge-attempt-stable-id' }),
      }),
      expect.any(Number),
      ['api.stripe.com'],
    );
  });

  it('simula um retry de rede: duas chamadas com o MESMO idempotencyKey enviam o MESMO header à Stripe — é isso que faz a Stripe tratar as duas como uma única cobrança em vez de duas cobranças reais', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    const chargeResponse = jsonResponse(200, {
      id: 'pi_retry',
      amount: 5000,
      currency: 'brl',
      status: 'requires_payment_method',
      created: 1700000000,
    });

    const stableKey = 'retry-of-the-same-attempt';
    const input = {
      amountCents: 5000,
      currency: 'BRL',
      customerEmail: 'a@b.com',
      idempotencyKey: stableKey,
    };

    // Primeira tentativa (a requisição original).
    fetchWithTimeoutMock.mockResolvedValueOnce(chargeResponse);
    await createStripeCharge(ORG_ID, conn.id, input);

    // "Retry de rede": o chamador não recebeu a resposta a tempo (ex.: timeout) e tenta de novo,
    // reenviando o MESMO idempotencyKey — nunca um novo valor gerado na hora do retry.
    fetchWithTimeoutMock.mockResolvedValueOnce(chargeResponse);
    await createStripeCharge(ORG_ID, conn.id, input);

    const postCalls = fetchWithTimeoutMock.mock.calls.filter(
      ([, init]) => (init as { method?: string })?.method === 'POST',
    );
    expect(postCalls).toHaveLength(2);

    const idempotencyHeaders = postCalls.map(
      ([, init]) => (init as { headers: Record<string, string> }).headers['Idempotency-Key'],
    );
    expect(idempotencyHeaders[0]).toBe(stableKey);
    expect(idempotencyHeaders[1]).toBe(stableKey);
  });

  it('duas tentativas de cobrança DISTINTAS (idempotencyKey diferente) enviam headers diferentes — não é uma chave fixa/hardcoded', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    const chargeResponse = jsonResponse(200, {
      id: 'pi_x',
      amount: 2000,
      currency: 'brl',
      status: 'requires_payment_method',
      created: 1700000000,
    });

    fetchWithTimeoutMock.mockResolvedValueOnce(chargeResponse);
    await createStripeCharge(ORG_ID, conn.id, {
      amountCents: 2000,
      currency: 'BRL',
      customerEmail: 'a@b.com',
      idempotencyKey: 'attempt-A',
    });

    fetchWithTimeoutMock.mockResolvedValueOnce(chargeResponse);
    await createStripeCharge(ORG_ID, conn.id, {
      amountCents: 2000,
      currency: 'BRL',
      customerEmail: 'a@b.com',
      idempotencyKey: 'attempt-B',
    });

    const postCalls = fetchWithTimeoutMock.mock.calls.filter(
      ([, init]) => (init as { method?: string })?.method === 'POST',
    );
    const idempotencyHeaders = postCalls.map(
      ([, init]) => (init as { headers: Record<string, string> }).headers['Idempotency-Key'],
    );
    expect(idempotencyHeaders[0]).toBe('attempt-A');
    expect(idempotencyHeaders[1]).toBe('attempt-B');
    expect(idempotencyHeaders[0]).not.toBe(idempotencyHeaders[1]);
  });
});

describe('testStripeConnection', () => {
  it('reporta falha honesta quando a Stripe responde erro (esgota as tentativas de retry de um 5xx sustentado)', async () => {
    vi.useFakeTimers();
    try {
      fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
      const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

      // Persistente (não "Once"): HTTP 500 é transiente (INTEGRATION-002) — sem isso as tentativas
      // de retry além da primeira ficariam sem mock configurado.
      fetchWithTimeoutMock.mockResolvedValue(jsonResponse(500, {}));
      const promise = testStripeConnection(ORG_ID, conn.id);
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.success).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('stripeRequest — INTEGRATION-002: retry/backoff em falha transiente', () => {
  it('reintenta em falha de rede e eventualmente sucede', async () => {
    vi.useFakeTimers();
    try {
      fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
      const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
      fetchWithTimeoutMock.mockClear();

      fetchWithTimeoutMock
        .mockRejectedValueOnce(new Error('fetch failed (ECONNRESET)'))
        .mockResolvedValueOnce(
          jsonResponse(200, {
            id: 'pi_after_retry',
            amount: 1000,
            currency: 'brl',
            status: 'requires_payment_method',
            created: 1700000000,
          }),
        );

      const promise = createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'retry-network',
      });
      await vi.runAllTimersAsync();
      const charge = await promise;

      expect(charge.paymentId).toBe('pi_after_retry');
      expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reintenta em HTTP 429/5xx e esgota as tentativas quando a falha persiste', async () => {
    vi.useFakeTimers();
    try {
      fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
      const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
      fetchWithTimeoutMock.mockClear();

      fetchWithTimeoutMock.mockResolvedValue(jsonResponse(503, {}));

      const promise = createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'retry-exhausted',
      });
      // Handler vazio só pra evitar o unhandledRejection do Node entre o runAllTimersAsync
      // resolver a rejeição e o expect().rejects abaixo de fato anexar seu handler — a asserção
      // real continua sendo o expect().rejects.toThrow() logo depois.
      promise.catch(() => {});
      await vi.runAllTimersAsync();

      await expect(promise).rejects.toThrow();
      // STRIPE_MAX_ATTEMPTS = 4 — nenhuma tentativa a mais, nenhuma a menos.
      expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('NÃO reintenta em erro definitivo (401) — só uma chamada de rede', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(401, { error: { message: 'Invalid API Key provided' } }),
    );

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'no-retry-definitive',
      }),
    ).rejects.toThrow();
    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(1);
  });
});

describe('FIX-BILLING — validação, tenant e falso sucesso', () => {
  it('rejeita centavos fracionados, moeda e e-mail inválidos sem chamar a Stripe', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000.5,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'attempt-frac',
      }),
    ).rejects.toThrow(/inteiro maior que zero/);
    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'REAL',
        customerEmail: 'a@b.com',
        idempotencyKey: 'attempt-cur',
      }),
    ).rejects.toThrow(/Moeda inválida/);
    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'sem-arroba',
        idempotencyKey: 'attempt-mail',
      }),
    ).rejects.toThrow(/E-mail do cliente inválido/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('envia metadata de tenant e devolve amount_received', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'pi_meta',
        amount: 5000,
        amount_received: 5000,
        currency: 'brl',
        status: 'succeeded',
        created: 1700000000,
      }),
    );

    const charge = await createStripeCharge(ORG_ID, conn.id, {
      amountCents: 5000,
      currency: 'BRL',
      customerEmail: 'a@b.com',
      idempotencyKey: 'attempt-meta',
    });

    expect(charge.amountReceivedCents).toBe(5000);
    const body = fetchWithTimeoutMock.mock.calls.at(-1)?.[1]?.body as URLSearchParams;
    expect(body.get('metadata[organizationId]')).toBe(ORG_ID);
    expect(body.get('metadata[stripeConnectionId]')).toBe(conn.id);
  });

  it('getStripeCharge: 404 vira null, mas 401 é erro explícito (não falso "não encontrada")', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(404, { error: { message: 'No such payment_intent' } }));
    await expect(getStripeCharge(ORG_ID, conn.id, 'pi_inexistente')).resolves.toBeNull();

    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(401, { error: { message: 'Invalid API Key' } }));
    await expect(getStripeCharge(ORG_ID, conn.id, 'pi_123')).rejects.toThrow(/HTTP 401/);
  });
});

describe('FIX-BILLING-2 — tenant e falso sucesso', () => {
  it('recusa chave publicável pk_ sem chamar a Stripe nem persistir', async () => {
    await expect(connectStripe(ORG_ID, { secretKey: 'pk_test_publica' })).rejects.toThrow(
      /não a publicável/,
    );
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
    expect(stripeStore).toHaveLength(0);
  });

  it('disconnect de conexão inexistente/de outro tenant é 404, não sucesso falso', async () => {
    await expect(disconnectStripe(ORG_ID, 'conn-de-outro-tenant')).rejects.toThrow(
      /não encontrada para esta organização/,
    );
  });

  it('recusa paymentMethodId fora do formato pm_ antes de cobrar', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'BRL',
        customerEmail: 'a@b.com',
        paymentMethodId: 'cartao-123',
        idempotencyKey: 'attempt-pm',
      }),
    ).rejects.toThrow(/paymentMethodId inválido/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });
});

describe('FIX-BILLING-3 — verdade de ambiente', () => {
  it('cobrança live lida com chave test é erro explícito, não verdade financeira', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'pi_live',
        amount: 1000,
        amount_received: 1000,
        currency: 'brl',
        status: 'succeeded',
        livemode: true,
        created: 1700000000,
      }),
    );

    await expect(getStripeCharge(ORG_ID, conn.id, 'pi_live')).rejects.toThrow(
      /ambiente divergente/,
    );
  });
});

describe('FIX-BILLING-4 — valor e duplicidade', () => {
  it('recusa moeda zero-decimal JPY sem chamar a Stripe (não cobra 100x)', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    fetchWithTimeoutMock.mockClear();

    await expect(
      createStripeCharge(ORG_ID, conn.id, {
        amountCents: 1000,
        currency: 'JPY',
        customerEmail: 'a@b.com',
        idempotencyKey: 'attempt-jpy',
      }),
    ).rejects.toThrow(/zero-decimal/);
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('recusa conectar a mesma chave duas vezes no mesmo tenant', async () => {
    fetchWithTimeoutMock.mockResolvedValue(jsonResponse(200, { object: 'balance' }));
    await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });

    await expect(connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' })).rejects.toThrow(
      /já está conectada/,
    );
    expect(stripeStore).toHaveLength(1);
  });
});

describe('FIX-BILLING-5 — segredo de webhook', () => {
  it('reconfigurar o mesmo segredo é no-op sem nova gravação/auditoria', async () => {
    fetchWithTimeoutMock.mockResolvedValueOnce(jsonResponse(200, { object: 'balance' }));
    const conn = await connectStripe(ORG_ID, { secretKey: 'sk_test_valid123' });
    await setStripeWebhookSecret(ORG_ID, conn.id, 'whsec_test_abc123');
    updateStripeMock.mockClear();
    auditLogMock.mockClear();

    const again = await setStripeWebhookSecret(ORG_ID, conn.id, 'whsec_test_abc123');

    expect(again.hasWebhookSecret).toBe(true);
    expect(updateStripeMock).not.toHaveBeenCalled();
    expect(auditLogMock).not.toHaveBeenCalled();
  });
});

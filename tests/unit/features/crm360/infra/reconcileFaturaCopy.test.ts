/**
 * FIX-CRM-RECEITA-23 — reconciliação de Fatura × Stripe sem artefato de cópia mascarado:
 * tenant/documento/conexão/PaymentIntent/ator copiados de PDF/planilha/página (largura total
 * ou zero-width) consultavam/gravavam fantasma, a idempotência não casava a mesma cobrança e
 * ator só-invisível passava como identificado. A fronteira do repositório normaliza antes de
 * consultar/gravar; só-invisível é erro visível, nunca sucesso nem consulta fantasma.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const crmCommercialDocumentFindFirst = vi.fn();
const crmCommercialDocumentFindFirstOrThrow = vi.fn();
const crmCommercialDocumentUpdate = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    crmCommercialDocument: {
      findFirst: (...args: unknown[]) => crmCommercialDocumentFindFirst(...args),
      findFirstOrThrow: (...args: unknown[]) => crmCommercialDocumentFindFirstOrThrow(...args),
      update: (...args: unknown[]) => crmCommercialDocumentUpdate(...args),
    },
  },
}));

const getStripeChargeMock = vi.fn();

const ensureDealClosureAllowedMock = vi.fn().mockResolvedValue({});
vi.mock('@/features/crm/application/dealClosureGate', () => ({
  ensureDealClosureAllowed: (...args: unknown[]) => ensureDealClosureAllowedMock(...args),
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('@/features/crm/infra/PrismaDealClosureGate', () => ({ prismaDealClosureGate: {} }));

const auditLogMock = vi.fn();
vi.mock('@/lib/audit/audit.service', () => ({
  AuditService: { log: (...args: unknown[]) => auditLogMock(...args) },
}));

const { PrismaCrm360Repository } = await import(
  '@/features/crm360/infra/PrismaCrm360Repository'
);

const repo = new PrismaCrm360Repository({ getStripeCharge: getStripeChargeMock });
const ORG = 'org-1';
const DOC_ID = 'doc-1';

function fullDocRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DOC_ID,
    organizationId: ORG,
    number: 'FAT-001',
    type: 'Fatura',
    status: 'Pago',
    title: 'Fatura de teste',
    currency: 'BRL',
    issueDate: new Date(),
    validUntil: null,
    dueDate: null,
    subtotal: 100,
    discount: 0,
    tax: 0,
    total: 100,
    lineItems: [],
    notes: null,
    terms: null,
    publicToken: 'token-1',
    sentAt: null,
    firstViewedAt: null,
    lastViewedAt: null,
    viewCount: 0,
    leadId: 'lead-1',
    lead: null,
    companyId: null,
    company: null,
    contactId: null,
    contact: null,
    stripeConnectionId: 'conn-1',
    stripePaymentIntentId: 'pi_123',
    paymentReconciledAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('reconcileFaturaStripePayment — FIX-CRM-RECEITA-23 artefato de cópia', () => {
  it('tenant/documento/conexão/PaymentIntent/ator em variante consultam e gravam na forma limpa', async () => {
    crmCommercialDocumentFindFirst.mockResolvedValue({
      type: 'Fatura',
      status: 'Aceito',
      leadId: 'lead-1',
      total: 100,
      // Moeda legada gravada na variante também casa a cobrança limpa.
      currency: 'ｂｒｌ',
      stripePaymentIntentId: null,
    });
    getStripeChargeMock.mockResolvedValue({
      paymentId: 'pi_123',
      amountCents: 10000,
      currency: 'ｂｒｌ\ufeff',
      status: 'ｓｕｃｃｅｅｄｅｄ',
      createdAt: new Date().toISOString(),
    });
    crmCommercialDocumentUpdate.mockResolvedValue(fullDocRow());

    const result = await repo.reconcileFaturaStripePayment(
      'ｏｒｇ-１\ufeff',
      'ｄｏｃ-１\u200b',
      'ｃｏｎｎ-１',
      'ｐｉ_１２３\u200b',
      'ｕｓｅｒ-４２',
    );

    expect(result.status).toBe('Pago');
    expect(crmCommercialDocumentFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DOC_ID, organizationId: ORG, deletedAt: null } }),
      expect.objectContaining({ where: { id: DOC_ID, organizationId: ORG } }),
    );
    expect(getStripeChargeMock).toHaveBeenCalledWith(ORG, 'conn-1', 'pi_123');
    expect(ensureDealClosureAllowedMock).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        organizationId: ORG,
        leadId: 'lead-1',
        evidenceRef: DOC_ID,
        triggeredBy: 'user-42',
      }),
    );
    expect(crmCommercialDocumentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DOC_ID, organizationId: ORG, deletedAt: null },
        where: { id: DOC_ID, organizationId: ORG },
        data: expect.objectContaining({
          status: 'Pago',
          stripeConnectionId: 'conn-1',
          stripePaymentIntentId: 'pi_123',
        }),
      }),
    );
    expect(auditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: DOC_ID,
        tenantId: ORG,
        afterState: { paymentReconciled: true, stripePaymentIntentId: 'pi_123' },
      }),
    );
  });

  it('idempotente: cobrança já gravada na variante casa o PaymentIntent limpo sem chamar a Stripe', async () => {
    crmCommercialDocumentFindFirst.mockResolvedValue({
      type: 'Fatura',
      status: 'Pago',
      leadId: null,
      total: 100,
      currency: 'BRL',
      stripePaymentIntentId: 'ｐｉ_１２３\u200b',
    });
    crmCommercialDocumentFindFirstOrThrow.mockResolvedValue(fullDocRow({ leadId: null }));

    const result = await repo.reconcileFaturaStripePayment(ORG, DOC_ID, 'conn-1', 'pi_123');

    expect(result.status).toBe('Pago');
    expect(getStripeChargeMock).not.toHaveBeenCalled();
    expect(crmCommercialDocumentUpdate).not.toHaveBeenCalled();
  });

  it('tenant/documento/conexão/PaymentIntent só-invisível é 400 sem consultar nada', async () => {
    const invisible = '\u200b\ufeff';
    for (const args of [
      [invisible, DOC_ID, 'conn-1', 'pi_123'],
      [ORG, invisible, 'conn-1', 'pi_123'],
      [ORG, DOC_ID, invisible, 'pi_123'],
      [ORG, DOC_ID, 'conn-1', invisible],
    ] as const) {
      await expect(
        repo.reconcileFaturaStripePayment(args[0], args[1], args[2], args[3]),
      ).rejects.toThrow(/obrigatório|inválido/i);
    }
    expect(crmCommercialDocumentFindFirst).not.toHaveBeenCalled();
    expect(getStripeChargeMock).not.toHaveBeenCalled();
    expect(crmCommercialDocumentUpdate).not.toHaveBeenCalled();
  });

  it('ator só-invisível com leadId é 401 sem gate nem gravação', async () => {
    crmCommercialDocumentFindFirst.mockResolvedValue({
      type: 'Fatura',
      status: 'Aceito',
      leadId: 'lead-1',
      total: 100,
      currency: 'BRL',
      stripePaymentIntentId: null,
    });
    getStripeChargeMock.mockResolvedValue({
      paymentId: 'pi_123',
      amountCents: 10000,
      currency: 'BRL',
      status: 'succeeded',
      createdAt: new Date().toISOString(),
    });

    await expect(
      repo.reconcileFaturaStripePayment(ORG, DOC_ID, 'conn-1', 'pi_123', '\u200b\ufeff'),
    ).rejects.toThrow(/usuário autenticado/);
    expect(ensureDealClosureAllowedMock).not.toHaveBeenCalled();
    expect(crmCommercialDocumentUpdate).not.toHaveBeenCalled();
  });
});

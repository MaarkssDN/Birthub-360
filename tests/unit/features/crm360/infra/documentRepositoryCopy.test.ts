/**
 * FIX-CRM-RECEITA-26 — fronteira do repositório de documentos comerciais sem artefato de
 * cópia mascarado: tenant/documento/vínculos/tipo/status/moeda/token/assinante copiados de
 * PDF/planilha/página (largura total ou zero-width) consultavam/gravavam fantasma fora da
 * reconciliação Stripe (frente 23) — lista vazia, 404 falso, enum incasável, token público
 * não achado e ator só-invisível como identificado. A fronteira normaliza antes de
 * consultar/gravar; só-invisível obrigatório é erro visível, nunca sucesso nem fantasma.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const docFindMany = vi.fn();
const docFindFirst = vi.fn();
const docFindUnique = vi.fn();
const docUpdate = vi.fn();
const txLeadFindFirst = vi.fn();
const txCompanyFindFirst = vi.fn();
const txContactFindFirst = vi.fn();
const txDocCreate = vi.fn();
const txDocFindFirst = vi.fn();
const txDocUpdate = vi.fn();
const txVersionCreate = vi.fn();
const txVersionFindMany = vi.fn();
const txQueryRaw = vi.fn();

const tx = {
  lead: { findFirst: (...args: unknown[]) => txLeadFindFirst(...args) },
  company: { findFirst: (...args: unknown[]) => txCompanyFindFirst(...args) },
  contact: { findFirst: (...args: unknown[]) => txContactFindFirst(...args) },
  crmCommercialDocument: {
    create: (...args: unknown[]) => txDocCreate(...args),
    findFirst: (...args: unknown[]) => txDocFindFirst(...args),
    update: (...args: unknown[]) => txDocUpdate(...args),
  },
  crmCommercialDocumentVersion: {
    create: (...args: unknown[]) => txVersionCreate(...args),
    findMany: (...args: unknown[]) => txVersionFindMany(...args),
  },
  $queryRaw: (...args: unknown[]) => txQueryRaw(...args),
};

vi.mock('@/lib/prisma', () => ({
  prisma: {
    crmCommercialDocument: {
      findMany: (...args: unknown[]) => docFindMany(...args),
      findFirst: (...args: unknown[]) => docFindFirst(...args),
      findUnique: (...args: unknown[]) => docFindUnique(...args),
      update: (...args: unknown[]) => docUpdate(...args),
    },
    crmCommercialDocumentVersion: { findMany: vi.fn().mockResolvedValue([]) },
  },
  runInTransaction: (fn: (client: typeof tx) => unknown) => fn(tx),
}));

const ensureDealClosureAllowedMock = vi.fn().mockResolvedValue({});
vi.mock('@/features/crm/application/dealClosureGate', () => ({
  ensureDealClosureAllowed: (...args: unknown[]) => ensureDealClosureAllowedMock(...args),
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('@/features/crm/infra/PrismaDealClosureGate', () => ({ prismaDealClosureGate: {} }));
vi.mock('@/features/crm360/infra/PrismaDiscountAuthorityGuard', () => ({
  assertDiscountAuthorityWithinTransaction: vi.fn().mockResolvedValue(undefined),
}));

const requestSignatureMock = vi.fn().mockResolvedValue({ id: 'sig-1', providerRequestId: 'gov-1' });
vi.mock('@/features/cadence/application/documentSignature', () => ({
  requestDocumentSignature: (...args: unknown[]) => requestSignatureMock(...args),
}));
vi.mock('@/features/cadence/infra/GovBrSignatureProviderPort', () => ({
  govBrSignatureProviderPort: {},
}));
vi.mock('@/features/cadence/infra/PrismaSignatureRequestRepository', () => ({
  prismaSignatureRequestRepository: {},
}));

const { PrismaCrmDocumentRepository } = await import(
  '@/features/crm360/infra/PrismaCrmDocumentRepository'
);

const repo = new PrismaCrmDocumentRepository({ getStripeCharge: vi.fn() });
const ORG = 'org-1';
const DOC_ID = 'doc-1';
const INVISIBLE = '\u200b\ufeff';

function fullDocRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DOC_ID,
    organizationId: ORG,
    number: 'PROP-1',
    type: 'Proposta',
    status: 'Rascunho',
    title: 'Proposta de teste',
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
    paymentReconciledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCrmDocumentRepository — FIX-CRM-RECEITA-26 artefato de cópia', () => {
  it('lista e status em variante consultam/gravam na forma limpa', async () => {
    docFindMany.mockResolvedValue([]);
    await repo.listDocuments('ｏｒｇ-１\ufeff', 'ｌｅａｄ-１\u200b');
    expect(docFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: ORG, leadId: 'lead-1' } }),
    );

    txQueryRaw.mockResolvedValue([{ id: DOC_ID }]);
    txDocFindFirst.mockResolvedValue({
      sentAt: null,
      status: 'Rascunho',
      leadId: 'lead-1',
      type: 'Proposta',
    });
    txDocUpdate.mockResolvedValue(fullDocRow({ status: 'Enviado' }));
    const result = await repo.updateDocumentStatus(
      'ｏｒｇ-１',
      'ｄｏｃ-１\u200b',
      'Ｅｎｖｉａｄｏ',
      'ｕｓｅｒ-４２',
    );
    expect(result.status).toBe('Enviado');
    expect(txDocFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DOC_ID, organizationId: ORG } }),
    );
    expect(txDocUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DOC_ID, organizationId: ORG },
        data: expect.objectContaining({ status: 'Enviado' }),
      }),
    );
  });

  it('criação em variante valida vínculos e grava documento/versão na forma limpa', async () => {
    txLeadFindFirst.mockResolvedValue({ id: 'lead-1' });
    txCompanyFindFirst.mockResolvedValue({ id: 'company-1' });
    txContactFindFirst.mockResolvedValue({ id: 'contact-1', companyId: 'company-1' });
    txDocCreate.mockResolvedValue(fullDocRow());
    txVersionCreate.mockResolvedValue({});

    await repo.createDocument(
      'ｏｒｇ-１\ufeff',
      {
        number: 'ＰＲＯＰ-１\u200b',
        type: 'Ｐｒｏｐｏｓｔａ' as never,
        status: 'Ｒａｓｃｕｎｈｏ' as never,
        title: 'Ｐｒｏｐｏｓｔａ\u200b comercial',
        currency: 'ｂｒｌ',
        issueDate: '２０２６-１２-２０T１２:００:００.０００Z',
        validUntil: null,
        dueDate: null,
        discount: 0,
        lineItems: [
          {
            productId: 'ｐｒｏｄ-１\u200b',
            name: 'Ｐｌａｎｏ\u200b anual',
            sku: 'ＳＫＵ-１',
            quantity: 1,
            unitPrice: 100,
            discountPercent: 0,
            taxPercent: 0,
          },
        ],
        notes: null,
        terms: null,
        leadId: 'ｌｅａｄ-１\u200b',
        companyId: 'ｃｏｍｐａｎｙ-１',
        contactId: 'ｃｏｎｔａｃｔ-１',
      },
      'ｕｓｅｒ-４２',
    );

    expect(txLeadFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'lead-1', organizationId: ORG }),
      }),
    );
    expect(txCompanyFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'company-1', organizationId: ORG }),
      }),
    );
    expect(txContactFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'contact-1', organizationId: ORG, deletedAt: null } }),
    );
    expect(txDocCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: ORG,
          number: 'PROP-1',
          type: 'Proposta',
          status: 'Rascunho',
          title: 'Proposta comercial',
          currency: 'BRL',
          leadId: 'lead-1',
          companyId: 'company-1',
          contactId: 'contact-1',
          lineItems: [
            expect.objectContaining({ productId: 'prod-1', name: 'Plano anual', sku: 'SKU-1' }),
          ],
        }),
      }),
    );
    expect(txVersionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: ORG, changedBy: 'user-42' }),
      }),
    );
  });

  it('edição em variante trava, versiona e grava na forma limpa', async () => {
    txQueryRaw.mockResolvedValue([{ id: DOC_ID }]);
    txVersionFindMany.mockResolvedValue([]);
    txVersionCreate.mockResolvedValue({});
    txDocUpdate.mockResolvedValue(fullDocRow());

    await repo.updateDocumentContent(
      'ｏｒｇ-１',
      'ｄｏｃ-１\u200b',
      {
        title: 'Ｐｒｏｐｏｓｔａ\u200b revisada',
        currency: 'ｂｒｌ',
        validUntil: '２０２７-０１-３１T１２:００:００.０００Z',
        dueDate: null,
        discount: 0,
        lineItems: [
          {
            productId: null,
            name: 'Ｐｌａｎｏ',
            sku: null,
            quantity: 1,
            unitPrice: 100,
            discountPercent: 0,
            taxPercent: 0,
          },
        ],
        notes: null,
        terms: null,
        changeReason: 'Ａｊｕｓｔｅ\u200b de escopo',
      },
      'ｕｓｅｒ-４２',
    );

    // $queryRaw é tagged template: valores interpolados vêm após o array de strings.
    expect(txQueryRaw.mock.calls[0].slice(1)).toEqual([DOC_ID, ORG]);
    expect(txVersionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: ORG,
          documentId: DOC_ID,
          changedBy: 'user-42',
          changeReason: 'Ajuste de escopo',
        }),
      }),
    );
    expect(txDocUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DOC_ID, organizationId: ORG },
        data: expect.objectContaining({ title: 'Proposta revisada', currency: 'BRL' }),
      }),
    );
  });

  it('token público e assinatura em variante casam a forma limpa', async () => {
    docFindUnique.mockResolvedValue(fullDocRow({ status: 'Enviado' }));
    docUpdate.mockResolvedValue(fullDocRow({ status: 'Visualizado' }));
    const view = await repo.recordDocumentView('ｔｏｋｅｎ-１\u200b');
    expect(view?.number).toBe('PROP-1');
    expect(docFindUnique).toHaveBeenCalledWith({ where: { publicToken: 'token-1' } });

    docFindFirst.mockResolvedValue(
      fullDocRow({ contact: { email: 'contato@empresa.com', name: 'Contato' } }),
    );
    await repo.requestDocumentSignature('ｏｒｇ-１', 'ｄｏｃ-１', 'ｕｓｅｒ-４２', {
      signerEmail: 'Ｃｌｉｅｎｔｅ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      signerName: 'Ｃｌｉｅｎｔｅ\u200b Silva',
    });
    expect(docFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DOC_ID, organizationId: ORG } }),
    );
    expect(requestSignatureMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: ORG,
        documentId: DOC_ID,
        signerEmail: 'cliente@empresa.com.br',
        signerName: 'Cliente Silva',
        requestedBy: 'user-42',
      }),
    );
  });

  it('só-invisível obrigatório é 400 sem consultar; ator só-invisível no Pago é 401', async () => {
    await expect(repo.listDocuments(INVISIBLE)).rejects.toThrow(/obrigatório|inválido/i);
    await expect(
      repo.createDocument(ORG, {
        type: 'Ｐｒｏｐｏｓｔａ' as never,
        status: 'Rascunho' as never,
        title: INVISIBLE,
        currency: 'BRL',
        discount: 0,
        lineItems: [
          { name: 'Plano', quantity: 1, unitPrice: 100, discountPercent: 0, taxPercent: 0 },
        ],
      }),
    ).rejects.toThrow(/obrigatório|inválido/i);
    await expect(repo.updateDocumentStatus(ORG, DOC_ID, INVISIBLE)).rejects.toThrow(
      /obrigatório|inválido/i,
    );
    await expect(repo.updateDocumentStatus(ORG, DOC_ID, 'Ｘｙｚ')).rejects.toThrow(
      /obrigatório|inválido/i,
    );
    expect(docFindMany).not.toHaveBeenCalled();
    expect(txDocCreate).not.toHaveBeenCalled();
    expect(docFindFirst).not.toHaveBeenCalled();

    expect(await repo.recordDocumentView(INVISIBLE)).toBeNull();
    expect(docFindUnique).not.toHaveBeenCalled();

    txQueryRaw.mockResolvedValue([{ id: DOC_ID }]);
    txDocFindFirst.mockResolvedValue({
      sentAt: null,
      status: 'Aceito',
      leadId: 'lead-1',
      type: 'Proposta',
    });
    await expect(repo.updateDocumentStatus(ORG, DOC_ID, 'Ｐａｇｏ', INVISIBLE)).rejects.toThrow(
      /usuário autenticado/,
    );
    expect(ensureDealClosureAllowedMock).not.toHaveBeenCalled();
    expect(txDocUpdate).not.toHaveBeenCalled();
  });

  it('C76: Pago com lead grava evento e status na mesma transação (lock + gate + update no tx)', async () => {
    txQueryRaw.mockResolvedValue([{ id: DOC_ID }]);
    txDocFindFirst.mockResolvedValue({
      sentAt: null,
      status: 'Aceito',
      leadId: 'lead-1',
      type: 'Proposta',
    });
    txDocUpdate.mockResolvedValue(fullDocRow({ status: 'Pago' }));

    const result = await repo.updateDocumentStatus(ORG, DOC_ID, 'Pago', 'user-42');

    expect(result.status).toBe('Pago');
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    expect(ensureDealClosureAllowedMock).toHaveBeenCalledTimes(1);
    expect(ensureDealClosureAllowedMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: ORG,
        leadId: 'lead-1',
        type: 'payment_confirmed',
        evidenceRef: DOC_ID,
        triggeredBy: 'user-42',
      }),
    );
    expect(txDocUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'Pago' }) }),
    );
    // Nada fora da transação: o caminho Pago não usa o client global.
    expect(docFindFirst).not.toHaveBeenCalled();
    expect(docUpdate).not.toHaveBeenCalled();
  });

  it('C76: duplo clique já em Pago é no-op do gate (sem segundo DealClosureEvent)', async () => {
    txQueryRaw.mockResolvedValue([{ id: DOC_ID }]);
    txDocFindFirst.mockResolvedValue({
      sentAt: null,
      status: 'Pago',
      leadId: 'lead-1',
      type: 'Proposta',
    });
    txDocUpdate.mockResolvedValue(fullDocRow({ status: 'Pago' }));

    const result = await repo.updateDocumentStatus(ORG, DOC_ID, 'Pago', 'user-42');

    expect(result.status).toBe('Pago');
    expect(ensureDealClosureAllowedMock).not.toHaveBeenCalled();
  });
});

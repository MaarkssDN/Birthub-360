/**
 * FIX-CRM-RECEITA-42 — soft-delete fora de documentos/produtos/itens.
 * A frente 41 fechou overview/board, mas documento excluído seguia listável,
 * editável, com status/reconciliação/assinatura operáveis (só a rota pública
 * checava `deletedAt`), produto excluído seguia no catálogo e item excluído
 * seguia somando em `Lead.amount` via aggregate.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const doc = {
  id: 'doc-1',
  organizationId: 'org-1',
  number: 'DOC-1',
  type: 'Proposta',
  status: 'Rascunho',
  title: 'Proposta',
  currency: 'BRL',
  issueDate: new Date(),
  validUntil: null,
  dueDate: null,
  sentAt: null,
  firstViewedAt: null,
  lastViewedAt: null,
  paymentReconciledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  lineItems: [],
  leadId: null,
  contact: null,
};

const m = {
  docFindMany: vi.fn(async () => []),
  docFindFirst: vi.fn(async () => ({ ...doc })),
  docFindFirstOrThrow: vi.fn(async () => ({ ...doc })),
  docUpdate: vi.fn(async () => ({ ...doc })),
  versionFindMany: vi.fn(async () => []),
  productFindMany: vi.fn(async () => []),
  itemFindMany: vi.fn(async () => []),
  itemDeleteMany: vi.fn(async () => ({ count: 1 })),
  itemAggregate: vi.fn(async () => ({ _sum: { total: 0 } })),
  leadUpdate: vi.fn(async () => ({})),
  txLeadFindFirst: vi.fn(async () => ({ id: 'lead-1' })),
  txCompanyFindFirst: vi.fn(async () => ({ id: 'company-1' })),
  txContactFindFirst: vi.fn(async () => ({ id: 'contact-1' })),
  txProductFindFirst: vi.fn(async () => ({ id: 'product-1' })),
  txDocCreate: vi.fn(async () => ({ ...doc })),
  txVersionCreate: vi.fn(async () => ({})),
  txItemCreate: vi.fn(async () => ({ id: 'item-1' })),
  txItemAggregate: vi.fn(async () => ({ _sum: { total: 10 } })),
  txLeadUpdate: vi.fn(async () => ({})),
  txQueryRaw: vi.fn(async () => [{ id: 'doc-1' }]),
  txDocUpdate: vi.fn(async () => ({ ...doc })),
  txVersionFindMany: vi.fn(async () => []),
};

const tx = {
  lead: { findFirst: m.txLeadFindFirst, update: m.txLeadUpdate },
  company: { findFirst: m.txCompanyFindFirst },
  contact: { findFirst: m.txContactFindFirst },
  crmProduct: { findFirst: m.txProductFindFirst },
  crmCommercialDocument: { create: m.txDocCreate, update: m.txDocUpdate },
  crmCommercialDocumentVersion: { create: m.txVersionCreate, findMany: m.txVersionFindMany },
  crmDealItem: { create: m.txItemCreate, aggregate: m.txItemAggregate },
  $queryRaw: m.txQueryRaw,
};

vi.mock('@/lib/prisma', () => ({
  prisma: {
    crmCommercialDocument: {
      findMany: m.docFindMany,
      findFirst: m.docFindFirst,
      findFirstOrThrow: m.docFindFirstOrThrow,
      update: m.docUpdate,
    },
    crmCommercialDocumentVersion: { findMany: m.versionFindMany },
    crmProduct: { findMany: m.productFindMany },
    crmDealItem: {
      findMany: m.itemFindMany,
      deleteMany: m.itemDeleteMany,
      aggregate: m.itemAggregate,
    },
    lead: { update: m.leadUpdate },
  },
  runInTransaction: (fn: (client: typeof tx) => unknown) => fn(tx),
}));
vi.mock('@/features/crm/application/dealClosureGate', () => ({
  ensureDealClosureAllowed: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/features/crm/infra/PrismaDealClosureGate', () => ({ prismaDealClosureGate: {} }));
vi.mock('@/features/crm360/infra/PrismaDiscountAuthorityGuard', () => ({
  assertDiscountAuthorityWithinTransaction: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/cadence/application/documentSignature', () => ({
  requestDocumentSignature: vi.fn().mockResolvedValue({ id: 'sig-1', providerRequestId: 'gov-1' }),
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
const { PrismaCrmDealItemsRepository } = await import(
  '@/features/crm360/infra/PrismaCrmDealItemsRepository'
);

const ORG = 'org-1';
const wheres = (mock: ReturnType<typeof vi.fn>) =>
  mock.mock.calls.map((c) => (c[0] as { where: Record<string, unknown> }).where);

beforeEach(() => vi.clearAllMocks());

describe('FIX-CRM-RECEITA-42 — soft-delete fora de documentos/itens', () => {
  it('documentos: lista/versões/status/assinatura filtram deletedAt null', async () => {
    const repo = new PrismaCrmDocumentRepository({ getStripeCharge: vi.fn() } as never);
    await repo.listDocuments(ORG, 'lead-1');
    await repo.listDocumentVersions(ORG, 'doc-1');
    await repo.updateDocumentStatus(ORG, 'doc-1', 'Enviado');
    m.docFindFirst.mockResolvedValueOnce({
      ...doc,
      contact: { email: 'a@b.com', name: 'A' },
    } as never);
    await repo.requestDocumentSignature(ORG, 'doc-1', 'user-1', {} as never);

    for (const where of wheres(m.docFindMany)) expect(where.deletedAt).toBeNull();
    for (const where of wheres(m.versionFindMany))
      expect((where.document as Record<string, unknown>).deletedAt).toBeNull();
    for (const where of wheres(m.docFindFirst)) expect(where.deletedAt).toBeNull();
    for (const where of wheres(m.docUpdate)) expect(where.deletedAt).toBeNull();
  });

  it('documentos: criação não vincula lead/empresa/contato soft-deleted', async () => {
    const repo = new PrismaCrmDocumentRepository({ getStripeCharge: vi.fn() } as never);
    await repo.createDocument(ORG, {
      type: 'Proposta',
      title: 'Proposta',
      leadId: 'lead-1',
      companyId: 'company-1',
      contactId: 'contact-1',
      lineItems: [{ name: 'Item', quantity: 1, unitPrice: 10, discountPercent: 0, taxPercent: 0 }],
    } as never);

    for (const mock of [m.txLeadFindFirst, m.txCompanyFindFirst, m.txContactFindFirst])
      for (const where of wheres(mock)) expect(where.deletedAt).toBeNull();
  });

  it('produtos/itens: catálogo, itens e aggregate de Lead.amount filtram deletedAt null', async () => {
    const repo = new PrismaCrmDealItemsRepository();
    await repo.listProducts(ORG);
    await repo.getDealItems(ORG, 'lead-1');
    await repo.addDealItem(
      ORG,
      'lead-1',
      {
        productId: 'product-1',
        name: 'Item',
        quantity: 1,
        unitPrice: 10,
        discountPercent: 0,
        taxPercent: 0,
      } as never,
      'user-1',
    );
    await repo.removeDealItem(ORG, 'lead-1', 'item-1');

    for (const mock of [
      m.productFindMany,
      m.itemFindMany,
      m.txLeadFindFirst,
      m.txProductFindFirst,
      m.txItemAggregate,
      m.txLeadUpdate,
      m.itemAggregate,
      m.leadUpdate,
    ])
      for (const where of wheres(mock)) expect(where.deletedAt).toBeNull();
  });
});

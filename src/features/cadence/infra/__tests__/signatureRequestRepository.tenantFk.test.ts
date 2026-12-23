import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AUTORIZACAO-9 (lote 49, HYPERION/MSG-20261215-0817):
 * `PrismaSignatureRequestRepository.create` gravava solicitação sobre
 * `documentId` (FK simples) sem conferir o documento no tenant;
 * `markSent`/`updateStatus` atualizavam só por id e
 * `recordSignatureDealClosure` movia o Lead sem guarda de tenant.
 */
const m = vi.hoisted(() => ({
  documentFindFirst: vi.fn(),
  leadFindFirst: vi.fn(),
  leadUpdate: vi.fn(),
  requestCreate: vi.fn(),
  requestUpdate: vi.fn(),
  closureCreate: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    crmCommercialDocument: { findFirst: m.documentFindFirst },
    crmDocumentSignatureRequest: { create: m.requestCreate, update: m.requestUpdate },
    dealClosureEvent: { create: m.closureCreate },
    lead: { findFirst: m.leadFindFirst, update: m.leadUpdate },
  },
}));

vi.mock('../../../../lib/eventsBus.js', () => ({ broadcastEvent: vi.fn() }));

import { prismaSignatureRequestRepository } from '../PrismaSignatureRequestRepository.js';

const draft = {
  organizationId: 'org-a',
  documentId: 'doc-1',
  provider: 'govbr',
  signerEmail: 'a@example.com',
  signerName: 'Ana',
  requestedBy: 'user-1',
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.requestCreate.mockResolvedValue({ id: 'req-1' });
  m.requestUpdate.mockResolvedValue({});
  m.closureCreate.mockResolvedValue({});
  m.leadUpdate.mockResolvedValue({});
});

describe('PrismaSignatureRequestRepository — isolamento por tenant', () => {
  it('documento de outro tenant: rejeita sem criar solicitação', async () => {
    m.documentFindFirst.mockResolvedValue(null);
    await expect(prismaSignatureRequestRepository.create(draft)).rejects.toThrow(
      'Documento não encontrado nesta organização.',
    );
    expect(m.requestCreate).not.toHaveBeenCalled();
  });

  it('documento do próprio tenant: cria solicitação', async () => {
    m.documentFindFirst.mockResolvedValue({ id: 'doc-1' });
    await expect(prismaSignatureRequestRepository.create(draft)).resolves.toEqual({ id: 'req-1' });
    expect(m.requestCreate).toHaveBeenCalledTimes(1);
  });

  it('markSent atualiza escopado por organização', async () => {
    await prismaSignatureRequestRepository.markSent('req-1', 'org-a', 'prov-1');
    expect(m.requestUpdate.mock.calls[0][0].where).toEqual({ id: 'req-1', organizationId: 'org-a' });
  });

  it('fechamento por assinatura com lead de outro tenant: nada é gravado', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    await expect(
      prismaSignatureRequestRepository.recordSignatureDealClosure({
        id: 'evt-1',
        organizationId: 'org-a',
        leadId: 'lead-de-outro-tenant',
        type: 'signature_completed',
        evidenceRef: 'req-1',
        triggeredBy: 'webhook',
        occurredAt: new Date(),
      } as never),
    ).rejects.toThrow('Lead vinculado não encontrado nesta organização.');
    expect(m.closureCreate).not.toHaveBeenCalled();
    expect(m.leadUpdate).not.toHaveBeenCalled();
  });
});

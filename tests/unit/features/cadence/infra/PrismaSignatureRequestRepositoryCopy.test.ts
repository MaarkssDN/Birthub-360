import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-CADENCIAS-58 — fronteira Prisma da assinatura casa a forma limpa igual ao
 * serviço (FIX-CADENCIAS-52): chamador direto com artefato de cópia
 * (fullwidth/zero-width) não grava/consulta tenant fantasma, e só-invisível
 * vale ausente (leitura `null` sem consultar; escrita falha explícito sem
 * gravar). R626-2 intacto: nenhuma trava de consentimento é tocada aqui.
 */

const signatureRequestCreate = vi.fn().mockResolvedValue({ id: 'request-1' });
const signatureRequestUpdate = vi.fn().mockResolvedValue({});
const signatureRequestFindFirst = vi.fn().mockResolvedValue(null);
const dealClosureEventCreate = vi.fn().mockResolvedValue({});
const leadFindUnique = vi.fn().mockResolvedValue(null);
const leadUpdate = vi.fn().mockResolvedValue({});

vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: {
    crmDocumentSignatureRequest: {
      create: (...args: unknown[]) => signatureRequestCreate(...args),
      update: (...args: unknown[]) => signatureRequestUpdate(...args),
      findFirst: (...args: unknown[]) => signatureRequestFindFirst(...args),
    },
    dealClosureEvent: {
      create: (...args: unknown[]) => dealClosureEventCreate(...args),
    },
    lead: {
      findUnique: (...args: unknown[]) => leadFindUnique(...args),
      update: (...args: unknown[]) => leadUpdate(...args),
    },
  },
}));

vi.mock('@prisma/client', () => ({
  SignatureRequestStatus: {
    Created: 'Created',
    Sent: 'Sent',
    Viewed: 'Viewed',
    Signed: 'Signed',
    Declined: 'Declined',
    Expired: 'Expired',
    Cancelled: 'Cancelled',
  },
  LeadStatus: { Negocios_Ganhos: 'Negocios_Ganhos' },
  Prisma: {},
}));

const broadcastEvent = vi.fn();
vi.mock('../../../../../src/lib/eventsBus.js', () => ({
  broadcastEvent: (...args: unknown[]) => broadcastEvent(...args),
}));

const contextRuns: Array<Record<string, unknown>> = [];
vi.mock('../../../../../src/lib/async-context.js', () => ({
  requestContext: {
    run: (store: Record<string, unknown>, fn: () => unknown) => {
      contextRuns.push(store);
      return fn();
    },
    getStore: () => undefined,
  },
}));

const { prismaSignatureRequestRepository } =
  await import('../../../../../src/features/cadence/infra/PrismaSignatureRequestRepository');

const INVISIBLE = '\u200b\ufeff\u00ad';

afterEach(() => {
  vi.clearAllMocks();
  contextRuns.length = 0;
});

describe('prismaSignatureRequestRepository — artefato de cópia (FIX-CADENCIAS-58)', () => {
  it('create/markSent em variante gravam a forma limpa; só-invisível falha sem gravar', async () => {
    await prismaSignatureRequestRepository.create({
      organizationId: 'ｏｒｇ－１\u200b',
      documentId: 'ｄｏｃ－１',
      provider: 'ＧｏｖＢｒ',
      signerEmail: 'ｓｉｇｎｅｒ＠ｅｘｅｍｐｌｏ．ｃｏｍ',
      signerName: INVISIBLE,
      requestedBy: 'ｕｓｅｒ－１\u200b',
    });
    expect(signatureRequestCreate).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-1',
        documentId: 'doc-1',
        provider: 'govbr',
        signerEmail: 'signer@exemplo.com',
        signerName: null,
        requestedBy: 'user-1',
        status: 'Created',
      },
      select: { id: true },
    });

    await prismaSignatureRequestRepository.markSent('ｒｅｑｕｅｓｔ－１', 'ｐｒｏｖ－１\u200b');
    expect(signatureRequestUpdate).toHaveBeenCalledWith({
      where: { id: 'request-1' },
      data: { status: 'Sent', providerRequestId: 'prov-1' },
    });

    await expect(
      prismaSignatureRequestRepository.create({
        organizationId: INVISIBLE,
        documentId: 'doc-1',
        provider: 'govbr',
        signerEmail: 'signer@exemplo.com',
        signerName: null,
        requestedBy: null,
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(prismaSignatureRequestRepository.markSent('request-1', INVISIBLE)).rejects.toThrow(
      /providerRequestId/,
    );
    expect(signatureRequestCreate).toHaveBeenCalledTimes(1);
    expect(signatureRequestUpdate).toHaveBeenCalledTimes(1);
  });

  it('leituras em variante consultam a forma limpa e devolvem ids limpos; só-invisível é null sem consultar', async () => {
    signatureRequestFindFirst.mockResolvedValueOnce({
      id: 'ｒｅｑｕｅｓｔ－１',
      organizationId: 'ｏｒｇ－１',
      documentId: 'ｄｏｃ－１',
      status: 'Sent',
      providerRequestId: 'ｐｒｏｖ－１',
    });
    const byId = await prismaSignatureRequestRepository.findById('ｒｅｑｕｅｓｔ－１', 'ｏｒｇ－１');
    expect(signatureRequestFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'request-1', organizationId: 'org-1' } }),
    );
    expect(contextRuns).toContainEqual({ tenantId: 'org-1' });
    expect(byId).toEqual({
      id: 'request-1',
      organizationId: 'org-1',
      documentId: 'doc-1',
      status: 'sent',
      providerRequestId: 'prov-1',
    });

    signatureRequestFindFirst.mockResolvedValueOnce({
      id: 'request-1',
      organizationId: 'ｏｒｇ－１',
      status: 'Signed',
      document: { leadId: 'ｌｅａｄ－１' },
    });
    const byProvider = await prismaSignatureRequestRepository.findByProviderRequestId(
      'ＧＯＶＢＲ',
      'ｐｒｏｖ－１',
    );
    expect(signatureRequestFindFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { provider: 'govbr', providerRequestId: 'prov-1' } }),
    );
    expect(byProvider).toEqual({
      id: 'request-1',
      organizationId: 'org-1',
      status: 'signed',
      leadId: 'lead-1',
    });

    signatureRequestFindFirst.mockResolvedValueOnce({
      id: 'request-1',
      status: 'Sent',
      provider: 'ＧｏｖＢｒ',
      signerEmail: 'ｓｉｇｎｅｒ＠ｅｘｅｍｐｌｏ．ｃｏｍ',
      requestedAt: new Date('2026-01-10T12:00:00.000Z'),
      respondedAt: null,
    });
    const byDocument = await prismaSignatureRequestRepository.findByDocumentId('ｏｒｇ－１', 'ｄｏｃ－１');
    expect(signatureRequestFindFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { documentId: 'doc-1', organizationId: 'org-1' } }),
    );
    expect(byDocument?.provider).toBe('govbr');
    expect(byDocument?.signerEmail).toBe('signer@exemplo.com');

    signatureRequestFindFirst.mockClear();
    await expect(prismaSignatureRequestRepository.findById(INVISIBLE, 'org-1')).resolves.toBeNull();
    await expect(
      prismaSignatureRequestRepository.findByProviderRequestId('govbr', INVISIBLE),
    ).resolves.toBeNull();
    await expect(
      prismaSignatureRequestRepository.findByDocumentId('org-1', INVISIBLE),
    ).resolves.toBeNull();
    expect(signatureRequestFindFirst).not.toHaveBeenCalled();
  });

  it('updateStatus em variante atualiza a forma limpa no tenant limpo; só-invisível falha sem atualizar', async () => {
    await prismaSignatureRequestRepository.updateStatus({
      id: 'ｒｅｑｕｅｓｔ－１',
      organizationId: 'ｏｒｇ－１',
      status: 'ｓｉｇｎｅｄ' as never,
      evidenceRef: 'ｅｖ－１\u200b',
      rawWebhookPayload: { ok: true },
    });
    expect(contextRuns).toContainEqual({ tenantId: 'org-1' });
    expect(signatureRequestUpdate).toHaveBeenCalledWith({
      where: { id: 'request-1' },
      data: expect.objectContaining({ status: 'Signed', evidenceRef: 'ev-1' }),
    });

    await expect(
      prismaSignatureRequestRepository.updateStatus({
        id: 'request-1',
        organizationId: INVISIBLE,
        status: 'signed',
        evidenceRef: null,
        rawWebhookPayload: {},
      }),
    ).rejects.toThrow(/organizationId/);
    expect(signatureRequestUpdate).toHaveBeenCalledTimes(1);
  });

  it('recordSignatureDealClosure em variante grava/fecha/broadcast na forma limpa; só-invisível falha sem gravar', async () => {
    const occurredAt = new Date('2026-01-12T09:30:00.000Z');
    await prismaSignatureRequestRepository.recordSignatureDealClosure({
      id: 'ｅｖｅｎｔ－１',
      organizationId: 'ｏｒｇ－１',
      leadId: 'ｌｅａｄ－１',
      type: 'signature_completed',
      evidenceRef: 'ｒｅｑｕｅｓｔ－１',
      triggeredBy: 'ｗｅｂｈｏｏｋ：ｇｏｖｂｒ',
      occurredAt,
    } as never);
    expect(contextRuns).toContainEqual({ tenantId: 'org-1' });
    expect(dealClosureEventCreate).toHaveBeenCalledWith({
      data: {
        id: 'event-1',
        organizationId: 'org-1',
        leadId: 'lead-1',
        type: 'SignatureCompleted',
        evidenceRef: 'request-1',
        triggeredBy: 'webhook:govbr',
        occurredAt,
      },
    });
    expect(leadFindUnique).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      select: { closedAt: true },
    });
    expect(leadUpdate).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: expect.objectContaining({ status: 'Negocios_Ganhos' }),
    });
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1' },
    });

    await expect(
      prismaSignatureRequestRepository.recordSignatureDealClosure({
        id: 'event-1',
        organizationId: 'org-1',
        leadId: INVISIBLE,
        type: 'signature_completed',
        evidenceRef: 'request-1',
        triggeredBy: 'webhook:govbr',
        occurredAt,
      } as never),
    ).rejects.toThrow(/leadId/);
    expect(dealClosureEventCreate).toHaveBeenCalledTimes(1);
  });
});

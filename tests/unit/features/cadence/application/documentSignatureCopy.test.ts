import { describe, expect, it, vi } from 'vitest';
import {
  applySignatureStatusUpdate,
  requestDocumentSignature,
  type SignatureProviderPort,
  type SignatureRequestRepositoryPort,
} from '@/features/cadence/application/documentSignature';
import type { SignatureStatus } from '@/shared/domain/signature';

function buildRepository(
  overrides: Partial<SignatureRequestRepositoryPort> = {},
): SignatureRequestRepositoryPort {
  return {
    create: vi.fn(async () => ({ id: 'request-1' })),
    findById: vi.fn(async () => null),
    markSent: vi.fn(async () => {}),
    findByProviderRequestId: vi.fn(async () => null),
    updateStatus: vi.fn(async () => {}),
    findByDocumentId: vi.fn(async () => null),
    recordSignatureDealClosure: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('documentSignature — artefato de cópia (FIX-CADENCIAS-52)', () => {
  it('solicitação em variante grava/envia forma limpa e casa o providerRequestId limpo', async () => {
    const repository = buildRepository();
    const provider: SignatureProviderPort = {
      sendForSignature: vi.fn(async () => ({ providerRequestId: 'ｐｒｏｖｉｄｅｒ－ｒｅｑｕｅｓｔ－１' })),
    };

    const result = await requestDocumentSignature(
      { repository, provider },
      {
        organizationId: 'ｏｒｇ－１',
        documentId: 'ｄｏｃ－１',
        provider: 'ＧｏｖＢｒ',
        signerEmail: 'ｓｉｇｎｅｒ＠ｅｘｅｍｐｌｏ．ｃｏｍ',
        signerName: '​Maria ',
        requestedBy: 'ｕｓｅｒ－１',
      },
    );

    expect(result).toEqual({ id: 'request-1', providerRequestId: 'provider-request-1' });
    expect(repository.create).toHaveBeenCalledWith({
      organizationId: 'org-1',
      documentId: 'doc-1',
      provider: 'govbr',
      signerEmail: 'signer@exemplo.com',
      signerName: 'Maria',
      requestedBy: 'user-1',
    });
    expect(repository.markSent).toHaveBeenCalledWith('request-1', 'provider-request-1');
  });

  it('obrigatório só-invisível falha explícito sem gravar nem enviar', async () => {
    const repository = buildRepository();
    const provider: SignatureProviderPort = {
      sendForSignature: vi.fn(async () => ({ providerRequestId: 'provider-request-1' })),
    };

    await expect(
      requestDocumentSignature(
        { repository, provider },
        {
          organizationId: 'org-1',
          documentId: 'doc-1',
          provider: 'govbr',
          signerEmail: '​',
        },
      ),
    ).rejects.toThrow(/signerEmail/);
    expect(repository.create).not.toHaveBeenCalled();
    expect(provider.sendForSignature).not.toHaveBeenCalled();
  });

  it('webhook em variante casa a solicitação gravada limpa e aplica signed + fechamento', async () => {
    const findByProviderRequestId = vi.fn(async (provider: string, providerRequestId: string) =>
      provider === 'govbr' && providerRequestId === 'provider-request-1'
        ? { id: 'request-1', organizationId: 'org-1', status: 'sent' as SignatureStatus, leadId: 'lead-1' }
        : null,
    );
    const repository = buildRepository({ findByProviderRequestId });

    const result = await applySignatureStatusUpdate(
      { repository },
      {
        provider: 'ＧＯＶＢＲ',
        providerRequestId: 'ｐｒｏｖｉｄｅｒ－ｒｅｑｕｅｓｔ－１',
        nextStatus: 'ｓｉｇｎｅｄ' as SignatureStatus,
        evidenceRef: 'ｃｅｒｔ－１２３',
        rawWebhookPayload: {},
      },
    );

    expect(result).toEqual({ applied: true });
    expect(findByProviderRequestId).toHaveBeenCalledWith('govbr', 'provider-request-1');
    expect(repository.updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'signed', evidenceRef: 'cert-123' }),
    );
    expect(repository.recordSignatureDealClosure).toHaveBeenCalledWith(
      expect.objectContaining({ triggeredBy: 'webhook:govbr' }),
    );
  });

  it('só-invisível nunca casa nem inventa evidência: not-found sem consultar, evidenceRef vira null', async () => {
    const repository = buildRepository({
      findByProviderRequestId: vi.fn(async () => ({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent' as SignatureStatus,
        leadId: null,
      })),
    });

    const missing = await applySignatureStatusUpdate(
      { repository },
      {
        provider: '​',
        providerRequestId: '﻿',
        nextStatus: 'signed',
        evidenceRef: '​',
        rawWebhookPayload: {},
      },
    );
    expect(missing).toEqual({ applied: false, reason: 'not-found' });
    expect(repository.findByProviderRequestId).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();

    const applied = await applySignatureStatusUpdate(
      { repository },
      {
        provider: 'govbr',
        providerRequestId: 'provider-request-1',
        nextStatus: 'signed',
        evidenceRef: '​',
        rawWebhookPayload: {},
      },
    );
    expect(applied).toEqual({ applied: true });
    expect(repository.updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ evidenceRef: null }),
    );
  });

  it('status fora do vocabulário segue sem aplicar (invalid-transition), sem inventar estado', async () => {
    const repository = buildRepository({
      findByProviderRequestId: vi.fn(async () => ({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent' as SignatureStatus,
        leadId: 'lead-1',
      })),
    });

    const result = await applySignatureStatusUpdate(
      { repository },
      {
        provider: 'govbr',
        providerRequestId: 'provider-request-1',
        nextStatus: 'ａｓｓｉｎａｄｏ' as SignatureStatus,
        evidenceRef: null,
        rawWebhookPayload: {},
      },
    );

    expect(result).toEqual({ applied: false, reason: 'invalid-transition' });
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(repository.recordSignatureDealClosure).not.toHaveBeenCalled();
  });
});

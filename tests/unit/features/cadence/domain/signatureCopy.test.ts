import { describe, expect, it, vi } from 'vitest';
import { applySignatureStatusUpdate } from '@/features/cadence/application/documentSignature';
import type { SignatureRequestRepositoryPort } from '@/features/cadence/application/documentSignature';
import {
  buildSignatureRequestDraft,
  isValidSignatureTransition,
  type SignatureStatus,
} from '@/shared/domain/signature';

/**
 * FIX-CRM-RECEITA-28 — cópia de PDF/planilha/página ou eco de webhook com artefato de cópia
 * (fullwidth/zero-width) na assinatura de documento comercial: status/provedor/id/e-mail em
 * variante não podem cair em transição inválida, consulta fantasma nem impedir o fechamento.
 */

describe('assinatura sem artefato de cópia mascarado', () => {
  it('transição casa status em variante e terminal em variante segue bloqueado', () => {
    expect(
      isValidSignatureTransition('ｓｅｎｔ' as SignatureStatus, 'ｓｉｇｎｅｄ\u200b' as SignatureStatus),
    ).toBe(true);
    expect(isValidSignatureTransition('ｓｉｇｎｅｄ' as SignatureStatus, 'sent')).toBe(false);
    expect(isValidSignatureTransition('sent', '\u200b\ufeff' as SignatureStatus)).toBe(false);
    expect(isValidSignatureTransition('sent', 'concluido' as SignatureStatus)).toBe(false);
  });

  it('rascunho limpa identidade/e-mail e só-invisível vira ausente', () => {
    const draft = buildSignatureRequestDraft({
      organizationId: 'ｏｒｇ-１\ufeff',
      documentId: 'ｄｏｃ-１\u200b',
      provider: 'ｇｏｖｂｒ',
      signerEmail: 'Ｓｉｇｎｅｒ＠Ｅｘｅｍｐｌｏ．ｃｏｍ',
      signerName: '\u200b\ufeff',
      requestedBy: 'ｕｓｅｒ-１\u200b',
    });

    expect(draft).toEqual({
      organizationId: 'org-1',
      documentId: 'doc-1',
      provider: 'govbr',
      signerEmail: 'signer@exemplo.com',
      signerName: null,
      requestedBy: 'user-1',
    });
  });

  it('webhook em variante consulta/grava limpo e signed fecha o negócio', async () => {
    const repository: SignatureRequestRepositoryPort = {
      create: vi.fn(async () => ({ id: 'request-1' })),
      markSent: vi.fn(async () => {}),
      findByProviderRequestId: vi.fn(async () => ({
        id: 'request-1',
        organizationId: 'org-1',
        status: 'sent' as SignatureStatus,
        leadId: 'lead-1',
      })),
      updateStatus: vi.fn(async () => {}),
      findByDocumentId: vi.fn(async () => null),
      recordSignatureDealClosure: vi.fn(async () => {}),
    };

    const result = await applySignatureStatusUpdate(
      { repository },
      {
        provider: 'ｇｏｖｂｒ\u200b',
        providerRequestId: 'ｐｒｏｖｉｄｅｒ-ｒｅｑｕｅｓｔ-１\ufeff',
        nextStatus: 'ｓｉｇｎｅｄ\u200b' as SignatureStatus,
        evidenceRef: 'ｃｅｒｔ-１２３\u200b',
        rawWebhookPayload: {},
      },
    );

    expect(result).toEqual({ applied: true });
    expect(repository.findByProviderRequestId).toHaveBeenCalledWith(
      'govbr',
      'provider-request-1',
    );
    expect(repository.updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'signed', evidenceRef: 'cert-123' }),
    );
    expect(repository.recordSignatureDealClosure).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'signature_completed', triggeredBy: 'webhook:govbr' }),
    );
  });

  it('status/provedor só-invisível não consulta fantasma nem aplica', async () => {
    const repository: SignatureRequestRepositoryPort = {
      create: vi.fn(async () => ({ id: 'request-1' })),
      markSent: vi.fn(async () => {}),
      findByProviderRequestId: vi.fn(async () => null),
      updateStatus: vi.fn(async () => {}),
      findByDocumentId: vi.fn(async () => null),
      recordSignatureDealClosure: vi.fn(async () => {}),
    };

    const invalidStatus = await applySignatureStatusUpdate(
      { repository },
      {
        provider: 'govbr',
        providerRequestId: 'provider-request-1',
        nextStatus: '\u200b\ufeff' as SignatureStatus,
        evidenceRef: null,
        rawWebhookPayload: {},
      },
    );
    const ghostProvider = await applySignatureStatusUpdate(
      { repository },
      {
        provider: '\u200b',
        providerRequestId: 'provider-request-1',
        nextStatus: 'signed',
        evidenceRef: null,
        rawWebhookPayload: {},
      },
    );

    expect(invalidStatus).toEqual({ applied: false, reason: 'invalid-transition' });
    expect(ghostProvider).toEqual({ applied: false, reason: 'not-found' });
    expect(repository.findByProviderRequestId).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });
});

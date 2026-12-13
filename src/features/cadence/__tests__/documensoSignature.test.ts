import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  type DocumensoEnvelopeInput,
  DocumensoDisabledError,
  type DocumensoTransportPort,
  DocumensoValidationError,
  mapDocumensoStatus,
  translateDocumensoWebhookEvent,
} from '../application/documensoSignature.js';
import { DocumensoSignatureProviderPort } from '../infra/DocumensoSignatureProviderPort.js';

const PDF = Buffer.from('%PDF-1.4 documento sintetico de teste');

function envelopeInput(overrides: Partial<DocumensoEnvelopeInput> = {}): DocumensoEnvelopeInput {
  return {
    organizationId: 'org-sintetica-1',
    documentId: 'doc-sintetico-1',
    signatureRequestId: 'sig-req-1',
    title: 'Proposta sintética',
    pdf: PDF,
    pdfSha256: createHash('sha256').update(PDF).digest('hex'),
    signerEmail: 'assinante@sintetico.example',
    signerName: 'Assinante Sintético',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    returnUrl: null,
    useCase: 'proposta-comercial-sintetica',
    legalReviewAcknowledged: true,
    retentionDays: 1825,
    ...overrides,
  };
}

/** Provedor falso: registra chamadas, nunca toca rede nem serviço real. */
function fakeTransport(
  result: { providerRequestId: string } = { providerRequestId: 'env-falso-1' },
): DocumensoTransportPort & { calls: DocumensoEnvelopeInput[] } {
  const calls: DocumensoEnvelopeInput[] = [];
  return {
    calls,
    async createEnvelope(input) {
      calls.push(input);
      return result;
    },
  };
}

describe('DocumensoSignatureProviderPort (fatia 1a, provedor falso)', () => {
  it('flag ligada: cria envelope pelo transporte e devolve o providerRequestId dele', async () => {
    const transport = fakeTransport();
    const adapter = new DocumensoSignatureProviderPort({ enabled: true }, transport);

    const result = await adapter.sendEnvelopeForSignature(envelopeInput());

    expect(result).toEqual({ providerRequestId: 'env-falso-1' });
    expect(transport.calls).toHaveLength(1);
    expect(transport.calls[0].signatureRequestId).toBe('sig-req-1');
  });

  it('flag desligada: recusa explícita e transporte nem é chamado', async () => {
    const transport = fakeTransport();
    const adapter = new DocumensoSignatureProviderPort({ enabled: false }, transport);

    await expect(adapter.sendEnvelopeForSignature(envelopeInput())).rejects.toBeInstanceOf(
      DocumensoDisabledError,
    );
    expect(transport.calls).toHaveLength(0);
  });

  it.each([
    ['organizationId vazio', { organizationId: ' ' }],
    ['signatureRequestId vazio', { signatureRequestId: '' }],
    ['PDF vazio', { pdf: Buffer.alloc(0) }],
    ['pdfSha256 inválido', { pdfSha256: 'nao-e-hash' }],
    ['signerEmail inválido', { signerEmail: 'sem-arroba' }],
    ['expiresAt no passado', { expiresAt: new Date(Date.now() - 1000) }],
    ['useCase vazio (R1)', { useCase: ' ' }],
    ['sem revisão jurídica (R1)', { legalReviewAcknowledged: false }],
    ['retentionDays zero (R2)', { retentionDays: 0 }],
    ['retentionDays fracionário (R2)', { retentionDays: 30.5 }],
  ] as const)('envelope inválido (%s) é rejeitado antes do transporte', async (_label, patch) => {
    const transport = fakeTransport();
    const adapter = new DocumensoSignatureProviderPort({ enabled: true }, transport);

    await expect(adapter.sendEnvelopeForSignature(envelopeInput(patch))).rejects.toBeInstanceOf(
      DocumensoValidationError,
    );
    expect(transport.calls).toHaveLength(0);
  });

  it('erro do transporte propaga — nunca vira envio confirmado', async () => {
    const transport: DocumensoTransportPort = {
      createEnvelope: vi.fn(async () => {
        throw new Error('serviço indisponível (sintético)');
      }),
    };
    const adapter = new DocumensoSignatureProviderPort({ enabled: true }, transport);

    await expect(adapter.sendEnvelopeForSignature(envelopeInput())).rejects.toThrow(
      'serviço indisponível (sintético)',
    );
  });

  it('resposta sem providerRequestId é erro, nunca id fabricado', async () => {
    const transport = fakeTransport({ providerRequestId: '  ' });
    const adapter = new DocumensoSignatureProviderPort({ enabled: true }, transport);

    await expect(adapter.sendEnvelopeForSignature(envelopeInput())).rejects.toThrow(
      /sem providerRequestId/,
    );
  });
});

describe('mapDocumensoStatus', () => {
  it.each([
    ['sent', 'sent'],
    ['viewed', 'viewed'],
    ['signed', 'signed'],
    ['completed', 'signed'],
    ['declined', 'declined'],
    ['rejected', 'declined'],
    ['expired', 'expired'],
    ['cancelled', 'cancelled'],
    ['canceled', 'cancelled'],
    ['  SIGNED ', 'signed'],
  ] as const)('mapeia %s -> %s', (raw, expected) => {
    expect(mapDocumensoStatus(raw)).toBe(expected);
  });

  it.each([['pending'], [''], [null], [undefined], [42], [{}]] as const)(
    'status desconhecido/inválido %s devolve null',
    (raw) => {
      expect(mapDocumensoStatus(raw)).toBeNull();
    },
  );
});

describe('translateDocumensoWebhookEvent', () => {
  it('traduz evento válido para o formato interno', () => {
    const payload = {
      providerRequestId: 'env-falso-1',
      status: 'completed',
      evidenceRef: 'trilha-sintetica-1',
    };
    expect(translateDocumensoWebhookEvent(payload)).toEqual({
      provider: 'documenso',
      providerRequestId: 'env-falso-1',
      nextStatus: 'signed',
      evidenceRef: 'trilha-sintetica-1',
      rawWebhookPayload: payload,
    });
  });

  it.each([
    ['payload nulo', null],
    ['payload não-objeto', 'signed'],
    ['sem providerRequestId', { status: 'signed' }],
    ['providerRequestId vazio', { providerRequestId: ' ', status: 'signed' }],
    ['status desconhecido', { providerRequestId: 'env-1', status: 'pending' }],
    ['sem status', { providerRequestId: 'env-1' }],
  ] as const)('%s devolve null (registrar e ignorar)', (_label, payload) => {
    expect(translateDocumensoWebhookEvent(payload)).toBeNull();
  });

  it('traduz payload real do Documenso {event, payload:{id, externalId}}', () => {
    const payload = {
      event: 'DOCUMENT_COMPLETED',
      payload: { id: 123, externalId: 'sig-req-1', status: 'COMPLETED' },
    };
    expect(translateDocumensoWebhookEvent(payload)).toMatchObject({
      provider: 'documenso',
      providerRequestId: '123',
      nextStatus: 'signed',
      evidenceRef: 'sig-req-1',
    });
  });

  it.each([
    ['DOCUMENT_SENT', 'sent'],
    ['DOCUMENT_OPENED', 'viewed'],
    ['DOCUMENT_SIGNED', 'signed'],
    ['DOCUMENT_REJECTED', 'declined'],
    ['RECIPIENT_EXPIRED', 'expired'],
  ] as const)('evento real %s -> %s', (event, expected) => {
    expect(translateDocumensoWebhookEvent({ event, payload: { id: 'env-9' } })).toMatchObject({
      providerRequestId: 'env-9',
      nextStatus: expected,
    });
  });

  it('DOCUMENT_CREATED não mapeia (null, registrar e ignorar)', () => {
    expect(
      translateDocumensoWebhookEvent({ event: 'DOCUMENT_CREATED', payload: { id: 1 } }),
    ).toBeNull();
  });

  it('evidenceRef ausente vira null, sem bloquear a tradução', () => {
    expect(
      translateDocumensoWebhookEvent({ providerRequestId: 'env-1', status: 'viewed' }),
    ).toMatchObject({ nextStatus: 'viewed', evidenceRef: null });
  });
});

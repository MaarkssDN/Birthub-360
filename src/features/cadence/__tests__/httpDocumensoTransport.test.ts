import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { DocumensoEnvelopeInput } from '../application/documensoSignature.js';
import { HttpDocumensoTransport } from '../infra/HttpDocumensoTransport.js';

const PDF = Buffer.from('%PDF-1.4 documento sintetico de teste');
const TOKEN = 'token-sintetico-nao-real';

function envelopeInput(): DocumensoEnvelopeInput {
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
  };
}

function jsonResponse(ok: boolean, status: number, body: unknown): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

describe('HttpDocumensoTransport (fatia 1b, fetch falso)', () => {
  it('cria envelope (multipart) e distribui, devolvendo o id do provedor', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const href = String(url);
      if (href.endsWith('/envelope/create')) return jsonResponse(true, 200, { id: 'env-1' });
      if (href.endsWith('/envelope/distribute')) return jsonResponse(true, 200, {});
      throw new Error(`URL inesperada: ${href}`);
    });
    const transport = new HttpDocumensoTransport(
      { baseUrl: 'http://127.0.0.1:3000/api/v2/', apiToken: TOKEN },
      fetchFn as typeof fetch,
    );

    const result = await transport.createEnvelope(envelopeInput());

    expect(result).toEqual({ providerRequestId: 'env-1' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const [createUrl, createInit] = fetchFn.mock.calls[0];
    expect(String(createUrl)).toBe('http://127.0.0.1:3000/api/v2/envelope/create');
    expect(createInit?.headers).toEqual({ Authorization: TOKEN });
    const form = createInit?.body as FormData;
    const payload = JSON.parse(String(form.get('payload')));
    expect(payload.externalId).toBe('sig-req-1');
    expect(payload.recipients[0]).toMatchObject({
      email: 'assinante@sintetico.example',
      role: 'SIGNER',
    });
    expect(form.get('files')).toBeInstanceOf(Blob);
    const [distributeUrl, distributeInit] = fetchFn.mock.calls[1];
    expect(String(distributeUrl)).toBe('http://127.0.0.1:3000/api/v2/envelope/distribute');
    expect(JSON.parse(String(distributeInit?.body))).toEqual({ envelopeId: 'env-1' });
  });

  it('HTTP de erro no create vira exceção sem vazar o token e sem distribuir', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(false, 401, { message: 'unauthorized' }));
    const transport = new HttpDocumensoTransport(
      { baseUrl: 'http://127.0.0.1:3000/api/v2', apiToken: TOKEN },
      fetchFn as typeof fetch,
    );

    const error = await transport.createEnvelope(envelopeInput()).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('HTTP 401');
    expect((error as Error).message).not.toContain(TOKEN);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('create sem id é erro, nunca id fabricado', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(true, 200, {}));
    const transport = new HttpDocumensoTransport(
      { baseUrl: 'http://127.0.0.1:3000/api/v2', apiToken: TOKEN },
      fetchFn as typeof fetch,
    );

    await expect(transport.createEnvelope(envelopeInput())).rejects.toThrow(/sem id/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('erro no distribute propaga (não marcar como enviado)', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/envelope/create')
        ? jsonResponse(true, 200, { id: 'env-2' })
        : jsonResponse(false, 500, {}),
    );
    const transport = new HttpDocumensoTransport(
      { baseUrl: 'http://127.0.0.1:3000/api/v2', apiToken: TOKEN },
      fetchFn as typeof fetch,
    );

    await expect(transport.createEnvelope(envelopeInput())).rejects.toThrow(
      /distribute falhou \(HTTP 500\)/,
    );
  });
});

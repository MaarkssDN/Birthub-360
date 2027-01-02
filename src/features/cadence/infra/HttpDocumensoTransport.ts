import type {
  DocumensoEnvelopeInput,
  DocumensoTransportPort,
} from '../application/documensoSignature.js';

export interface HttpDocumensoTransportConfig {
  /** Base da API v2 do serviço Documenso isolado (ex.: http://127.0.0.1:3000/api/v2). */
  baseUrl: string;
  /** Token de API do Documenso. Segredo: nunca logado nem incluído em mensagens de erro. */
  apiToken: string;
  /** Posição do campo de assinatura (percentuais da página). Padrão: página 1, rodapé. */
  signatureField?: { page: number; positionX: number; positionY: number };
}

type FetchFn = typeof fetch;

/**
 * Transporte HTTP real do Documenso (fatia 1b), conforme documentação oficial
 * (docs.documenso.com — Common Workflows, API v2, lidos em 2026-12-13):
 * 1. `POST /envelope/create` multipart (`payload` JSON + `files` PDF), com
 *    `externalId` = nosso `signatureRequestId` (idempotência/casamento de webhook);
 * 2. `POST /envelope/distribute` com `{ envelopeId }` para enviar os links.
 * Autenticação: header `Authorization: <token>` (sem prefixo, como na doc oficial).
 *
 * Fronteiras honestas:
 * - paridade com a tag/imagem self-hosted fixada (§15) ainda NÃO confirmada contra
 *   serviço real; flag do adapter nasce desligada e nada aqui liga sozinho;
 * - `expiresAt`/`retentionDays`/`useCase` são travas internas (R1/R2) e NÃO são
 *   enviados ao provedor sem campo confirmado na doc da tag fixada;
 * - erro HTTP vira exceção com status — nunca envelope "enviado" sem confirmação.
 */
export class HttpDocumensoTransport implements DocumensoTransportPort {
  constructor(
    private readonly config: HttpDocumensoTransportConfig,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  async createEnvelope(input: DocumensoEnvelopeInput): Promise<{ providerRequestId: string }> {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const field = this.config.signatureField ?? { page: 1, positionX: 10, positionY: 80 };

    const payload = {
      type: 'DOCUMENT',
      title: input.title,
      externalId: input.signatureRequestId,
      recipients: [
        {
          email: input.signerEmail,
          name: input.signerName ?? input.signerEmail,
          role: 'SIGNER',
          signingOrder: 1,
          fields: [
            {
              identifier: 0,
              type: 'SIGNATURE',
              page: field.page,
              positionX: field.positionX,
              positionY: field.positionY,
              width: 30,
              height: 5,
            },
            {
              identifier: 0,
              type: 'DATE',
              page: field.page,
              positionX: 50,
              positionY: field.positionY,
              width: 20,
              height: 3,
            },
          ],
        },
      ],
      meta: {
        subject: `Assinatura: ${input.title}`,
        message: 'Revise e assine o documento anexo.',
      },
    };

    const formData = new FormData();
    formData.append('payload', JSON.stringify(payload));
    formData.append(
      'files',
      new Blob([new Uint8Array(input.pdf)], { type: 'application/pdf' }),
      `${input.documentId}.pdf`,
    );

    const createResponse = await this.fetchFn(`${base}/envelope/create`, {
      method: 'POST',
      headers: { Authorization: this.config.apiToken },
      body: formData,
    });
    if (!createResponse.ok) {
      throw new Error(
        `Documenso envelope/create falhou (HTTP ${createResponse.status}) — envelope não criado.`,
      );
    }
    const created = (await createResponse.json()) as { id?: unknown };
    const envelopeId = typeof created.id === 'string' ? created.id : '';
    if (!envelopeId.trim()) {
      throw new Error('Documenso envelope/create respondeu sem id de envelope.');
    }

    const distributeResponse = await this.fetchFn(`${base}/envelope/distribute`, {
      method: 'POST',
      headers: {
        Authorization: this.config.apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ envelopeId }),
    });
    if (!distributeResponse.ok) {
      throw new Error(
        `Documenso envelope/distribute falhou (HTTP ${distributeResponse.status}) para o envelope ${envelopeId} — não marcar como enviado.`,
      );
    }

    return { providerRequestId: envelopeId };
  }
}

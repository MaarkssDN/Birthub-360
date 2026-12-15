import { logger } from '../../../lib/logger.js';
import {
  type DocumensoEnvelopeInput,
  DocumensoDisabledError,
  type DocumensoTransportPort,
  type ExtendedSignatureProviderPort,
  validateDocumensoEnvelopeInput,
} from '../application/documensoSignature.js';

export interface DocumensoAdapterConfig {
  /**
   * Flag do provedor. Nasce desligada (kill switch ligado): com `false`, o adapter
   * recusa explicitamente e nada é enviado — nunca finge envio. Ligar é decisão
   * separada, fora desta fatia.
   */
  enabled: boolean;
}

/**
 * Adapter Documenso (fatia 1a) — implementa o port estendido sobre um transporte
 * injetado. O transporte HTTP real contra o serviço isolado entra na fatia 1b, com
 * endpoints/campos confirmados na tag fixada; aqui a prova é com provedor falso.
 *
 * Regras que este adapter garante:
 * - flag desligada => `DocumensoDisabledError`, transporte nem é chamado;
 * - envelope inválido => `DocumensoValidationError` antes de qualquer chamada;
 * - erro do transporte propaga — o chamador nunca marca `sent` sem confirmação;
 * - resposta sem `providerRequestId` é erro, nunca um id fabricado localmente.
 */
export class DocumensoSignatureProviderPort implements ExtendedSignatureProviderPort {
  constructor(
    private readonly config: DocumensoAdapterConfig,
    private readonly transport: DocumensoTransportPort,
  ) {}

  async sendEnvelopeForSignature(
    input: DocumensoEnvelopeInput,
  ): Promise<{ providerRequestId: string }> {
    if (!this.config.enabled) {
      throw new DocumensoDisabledError();
    }
    validateDocumensoEnvelopeInput(input);

    const { providerRequestId } = await this.transport.createEnvelope(input);
    if (!providerRequestId?.trim()) {
      throw new Error(
        'Documenso respondeu sem providerRequestId — solicitação não pode ser marcada como enviada.',
      );
    }

    logger.info(
      {
        organizationId: input.organizationId,
        documentId: input.documentId,
        signatureRequestId: input.signatureRequestId,
        providerRequestId,
      },
      '[Documenso] Envelope criado para assinatura simples (fatia 1a, transporte injetado)',
    );
    return { providerRequestId };
  }
}

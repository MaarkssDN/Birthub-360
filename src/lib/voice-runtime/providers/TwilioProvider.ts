import type { WebSocket } from 'ws';
import { logger } from '../../logger.js';
import { sanitizeObjectForLogging } from '../../security/credentialCrypto.js';
import {
  BaseProvider,
  type ProviderContext,
  type ProviderInput,
  type ProviderResponse,
} from './BaseProvider.js';

export class TwilioProvider extends BaseProvider {
  public id = 'Twilio';
  public name = 'Twilio Media Streams';
  public type = 'E2E' as const;
  private wss?: WebSocket;

  public async initialize(config: Record<string, unknown>): Promise<void> {
    // Config pode trazer authToken/apiKey da conta Twilio — nunca logar em claro.
    logger.debug(sanitizeObjectForLogging(config), `[${this.name}] Initialized with config`);
  }

  public async process(
    _input: ProviderInput,
    _context?: ProviderContext,
  ): Promise<ProviderResponse> {
    // Sem pipeline de mídia implementado: sucesso aqui seria fabricado e impediria
    // o FailoverEngine de cair para um provedor real. Falhar alto e observável.
    throw new Error(
      this.wss
        ? 'Twilio Media Streams: processamento de mídia não implementado.'
        : 'Twilio Media Streams: nenhum stream conectado.',
    );
  }

  public async connectStream(ws: WebSocket) {
    this.wss = ws;

    this.wss.on('message', (msg) => {
      // Decode twilio media payload
      // Extract mu-law or similar and process to raw PCM for AudioPipeline
      logger.debug({ length: msg.toString().length }, 'Received Twilio chunk length');
    });
  }

  public async checkHealth(): Promise<boolean> {
    // Sem stream conectado não há saúde a reportar — return true era fabricado.
    return !!this.wss;
  }

  public async destroy(): Promise<void> {
    if (this.wss) {
      this.wss.close();
    }
    logger.debug(`[${this.name}] Destroyed`);
  }
}

export const twilioProvider = new TwilioProvider();

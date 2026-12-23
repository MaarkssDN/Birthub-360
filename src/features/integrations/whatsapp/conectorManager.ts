/**
 * conectorManager.ts (Passo 060)
 * Gerenciador de conectores WhatsApp (Baileys vs Cloud API Oficial) com verificação prévia de opt-out.
 */

import { logger } from '../../../lib/logger.js';

type WhatsAppDriver = 'BAILEYS' | 'CLOUD_API';

export interface SendMessagePayload {
  organizationId: string;
  driver: WhatsAppDriver;
  toPhone: string;
  messageText: string;
  templateId?: string;
  isOptedOut?: boolean; // Verificado via camada de privacidade
}

export interface SendMessageResult {
  sent: boolean;
  messageId?: string;
  driverUsed: WhatsAppDriver;
  error?: string;
}

export type WhatsAppDriverSender = (payload: SendMessagePayload) => Promise<{ messageId: string }>;

export class WhatsAppConnectorManager {
  constructor(
    private readonly senders: Partial<Record<WhatsAppDriver, WhatsAppDriverSender>> = {},
  ) {}

  /**
   * Envia mensagem pelo driver configurado com bloqueio estrito contra opt-out LGPD.
   * Verdade de envio: `sent: true` SOMENTE com messageId devolvido pelo sender real do
   * driver. Sem sender configurado, o resultado é falha explícita — nunca sucesso
   * fabricado com ID local (antes retornava `baileys-msg-<Date.now()>` sem enviar nada).
   */
  async sendMessage(payload: SendMessagePayload): Promise<SendMessageResult> {
    const { organizationId, driver, toPhone, isOptedOut } = payload;

    if (!organizationId || !toPhone) {
      throw new Error('Parâmetros obrigatórios ausentes (organizationId ou toPhone)');
    }

    // 1. Bloqueio prévio mandatório de opt-out (LGPD)
    if (isOptedOut) {
      logger.warn(
        { organizationId, toPhone },
        '[WhatsAppConnector] Disparo bloqueado: destinatário possui registro de opt-out ativo.',
      );
      return {
        sent: false,
        driverUsed: driver,
        error: 'DISPARO_BLOQUEADO_OPT_OUT',
      };
    }

    // 2. Roteamento por driver — só envia se houver sender real configurado.
    const sender = this.senders[driver];
    if (!sender) {
      logger.error(
        { organizationId, driver },
        '[WhatsAppConnector] Driver sem sender configurado; mensagem NÃO enviada.',
      );
      return { sent: false, driverUsed: driver, error: 'DRIVER_NAO_CONFIGURADO' };
    }
    try {
      const { messageId } = await sender(payload);
      if (!messageId) {
        return { sent: false, driverUsed: driver, error: 'PROVEDOR_SEM_CONFIRMACAO' };
      }
      return { sent: true, driverUsed: driver, messageId };
    } catch (err) {
      logger.error(
        { err, organizationId, driver },
        '[WhatsAppConnector] Falha no envio pelo driver; mensagem NÃO confirmada.',
      );
      return { sent: false, driverUsed: driver, error: 'FALHA_NO_ENVIO' };
    }
  }
}

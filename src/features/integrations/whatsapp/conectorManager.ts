/**
 * conectorManager.ts — Gerenciador de conectores WhatsApp (56 Luna, N49/C65).
 *
 * Antes este módulo fabricava `sent: true` e um messageId falso sem enviar
 * nada (violava "não afirmar sucesso sem confirmação"). Agora:
 * - CLOUD_API: envio real à Meta WhatsApp Cloud API (fetch injetável).
 *   Fora da janela de atendimento de 24h, a Meta só aceita template
 *   aprovado — sem template, falha explícita antes de chamar a API.
 * - BAILEYS / EVOLUTION: só enviam via sender injetado por quem já opera
 *   esses transportes (whatsapp.service.ts). Sem sender, erro explícito.
 * - Transporte não configurado NUNCA vira sucesso.
 * - Opt-out (LGPD) bloqueia antes de qualquer transporte.
 * - Token nunca vai para log/erro; telefone só mascarado.
 *
 * O transporte padrão continua sendo decisão do Marks (N49/C65): o driver
 * é explícito por chamada, este módulo não escolhe por ninguém.
 */

export type WhatsAppDriver = 'BAILEYS' | 'CLOUD_API' | 'EVOLUTION';

export interface SendMessagePayload {
  organizationId: string;
  driver: WhatsAppDriver;
  toPhone: string;
  messageText: string;
  /** Nome do template aprovado na Meta (obrigatório fora da janela de 24h). */
  templateId?: string;
  templateLanguage?: string;
  /** false = fora da janela de 24h; undefined = desconhecido (exige template no Cloud). */
  within24hWindow?: boolean;
  isOptedOut?: boolean; // Verificado via camada de privacidade
}

export interface SendMessageResult {
  sent: boolean;
  messageId?: string;
  driverUsed: WhatsAppDriver;
  error?: string;
}

export interface CloudApiConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
  fetchFn?: typeof fetch;
}

/** Sender real de Baileys/Evolution, injetado por quem opera o transporte. */
export type InjectedSender = (input: {
  organizationId: string;
  toPhone: string;
  messageText: string;
}) => Promise<{ messageId: string }>;

export interface WhatsAppConnectorConfig {
  cloudApi?: CloudApiConfig;
  baileysSend?: InjectedSender;
  evolutionSend?: InjectedSender;
  logger?: {
    info: (obj: Record<string, unknown>, msg: string) => void;
    warn: (obj: Record<string, unknown>, msg: string) => void;
  };
}

const MAX_TEXT_LENGTH = 4096;

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  // E.164 sem '+': código do país + número, 10–15 dígitos.
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

function maskPhone(digits: string): string {
  return digits.length <= 4 ? '****' : `***${digits.slice(-4)}`;
}

export class WhatsAppConnectorManager {
  constructor(private readonly config: WhatsAppConnectorConfig = {}) {}

  async sendMessage(payload: SendMessagePayload): Promise<SendMessageResult> {
    const { organizationId, driver, messageText, isOptedOut } = payload;
    if (!organizationId || !payload.toPhone) {
      throw new Error('Parâmetros obrigatórios ausentes (organizationId ou toPhone)');
    }
    const fail = (error: string): SendMessageResult => ({ sent: false, driverUsed: driver, error });

    // 1. Bloqueio prévio mandatório de opt-out (LGPD)
    if (isOptedOut) {
      this.config.logger?.warn(
        { organizationId },
        '[WhatsAppConnector] Disparo bloqueado: opt-out ativo.',
      );
      return fail('DISPARO_BLOQUEADO_OPT_OUT');
    }

    const toPhone = normalizePhone(payload.toPhone);
    if (!toPhone) return fail('TELEFONE_INVALIDO');
    if (!messageText?.trim() && !payload.templateId) return fail('MENSAGEM_VAZIA');
    if (messageText && messageText.length > MAX_TEXT_LENGTH) return fail('MENSAGEM_MUITO_LONGA');

    // 2. Roteamento por driver — sem configuração, erro explícito (nunca sucesso falso)
    if (driver === 'CLOUD_API') return this.sendViaCloudApi(payload, toPhone, fail);
    if (driver === 'BAILEYS' || driver === 'EVOLUTION') {
      const sender = driver === 'BAILEYS' ? this.config.baileysSend : this.config.evolutionSend;
      if (!sender) return fail('TRANSPORTE_NAO_CONFIGURADO');
      try {
        const { messageId } = await sender({ organizationId, toPhone, messageText });
        if (!messageId) return fail('TRANSPORTE_SEM_CONFIRMACAO');
        return { sent: true, driverUsed: driver, messageId };
      } catch {
        this.config.logger?.warn(
          { organizationId, driver, toPhone: maskPhone(toPhone) },
          '[WhatsAppConnector] Falha no transporte injetado.',
        );
        return fail('FALHA_NO_TRANSPORTE');
      }
    }
    throw new Error(`Driver desconhecido: ${driver}`);
  }

  private async sendViaCloudApi(
    payload: SendMessagePayload,
    toPhone: string,
    fail: (error: string) => SendMessageResult,
  ): Promise<SendMessageResult> {
    const cloud = this.config.cloudApi;
    if (!cloud?.accessToken || !cloud?.phoneNumberId) return fail('TRANSPORTE_NAO_CONFIGURADO');

    const useTemplate = Boolean(payload.templateId);
    if (!useTemplate && payload.within24hWindow !== true) {
      // Meta rejeita texto livre fora da janela de 24h; falhar antes, com motivo claro.
      return fail('TEMPLATE_OBRIGATORIO_FORA_JANELA_24H');
    }

    const version = cloud.apiVersion ?? 'v21.0';
    const fetchFn = cloud.fetchFn ?? fetch;
    const body = useTemplate
      ? {
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'template',
          template: {
            name: payload.templateId,
            language: { code: payload.templateLanguage ?? 'pt_BR' },
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'text',
          text: { body: payload.messageText },
        };

    let response: Response;
    try {
      response = await fetchFn(
        `https://graph.facebook.com/${version}/${cloud.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloud.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
      );
    } catch {
      return fail('FALHA_DE_REDE_CLOUD_API');
    }

    const data = (await response.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
      error?: { code?: number };
    } | null;

    if (!response.ok) {
      this.config.logger?.warn(
        { organizationId: payload.organizationId, status: response.status, code: data?.error?.code },
        '[WhatsAppConnector] Cloud API recusou o envio.',
      );
      return fail(`CLOUD_API_ERRO_${data?.error?.code ?? response.status}`);
    }
    const messageId = data?.messages?.[0]?.id;
    if (!messageId) return fail('CLOUD_API_SEM_CONFIRMACAO');
    this.config.logger?.info(
      { organizationId: payload.organizationId, toPhone: maskPhone(toPhone) },
      '[WhatsAppConnector] Enviado via WhatsApp Cloud API oficial.',
    );
    return { sent: true, driverUsed: 'CLOUD_API', messageId };
  }
}

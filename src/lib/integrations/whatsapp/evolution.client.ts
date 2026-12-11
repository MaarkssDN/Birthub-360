/**
 * evolution.client.ts — cliente HTTP mínimo da Evolution API 2.3.8 (Agente 56, Onda 1 Blueprint 45).
 *
 * Transporte alternativo atrás de `whatsapp.service.ts`, selecionado por
 * `WHATSAPP_TRANSPORT=evolution` (default: Baileys embutido). Este cliente NÃO conhece regra de
 * domínio: consentimento opt-in, opt-out, janela comercial e throttler anti-ban continuam no
 * Birthub, antes de qualquer chamada aqui. Nenhum log é emitido neste arquivo — em especial,
 * nunca `apikey`, QR, telefone ou corpo de mensagem. Sucesso sem prova (ex.: envio sem
 * `key.id`) é tratado como falha, nunca como sucesso presumido.
 */

export const EVOLUTION_API_VERSION = '2.3.8';

const DEFAULT_TIMEOUT_MS = 15_000;

export class EvolutionApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'EvolutionApiError';
    this.status = status;
    this.code = code;
  }
}

export interface EvolutionClientConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface EvolutionWebhookConfig {
  url: string;
  secret: string;
}

/** Allowlist de eventos do webhook — a mesma que a rota de entrada do Birthub aceita. */
export const EVOLUTION_WEBHOOK_EVENTS = [
  'MESSAGES_UPSERT',
  'CONNECTION_UPDATE',
  'QRCODE_UPDATED',
] as const;

function webhookPayload(webhook: EvolutionWebhookConfig): Record<string, unknown> {
  return {
    enabled: true,
    url: webhook.url,
    byEvents: false,
    base64: false,
    headers: { 'x-evolution-webhook-secret': webhook.secret },
    events: [...EVOLUTION_WEBHOOK_EVENTS],
  };
}

export type EvolutionConnectionState = 'open' | 'connecting' | 'close';

export interface EvolutionWhatsAppNumber {
  number: string;
  exists: boolean;
  jid: string | null;
}

/** Nome da instância Evolution do tenant: mapeamento 1:1 auditável, sem dado de cliente. */
export function evolutionInstanceName(organizationId: string): string {
  return `bh-${organizationId}`;
}

/** Inverso de `evolutionInstanceName`; `null` para qualquer nome fora do padrão do Birthub. */
export function organizationIdFromEvolutionInstance(instanceName: unknown): string | null {
  if (typeof instanceName !== 'string') return null;
  const match = /^bh-([A-Za-z0-9_-]{1,128})$/.exec(instanceName);
  return match ? match[1] : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export class EvolutionApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(config: EvolutionClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: {
          apikey: this.apiKey,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'AbortError';
      throw new EvolutionApiError(
        502,
        timedOut ? 'EVOLUTION_TIMEOUT' : 'EVOLUTION_UNREACHABLE',
        timedOut
          ? 'Evolution API não respondeu dentro do timeout.'
          : 'Evolution API inacessível.',
      );
    } finally {
      clearTimeout(timer);
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      // Só o status e um código curto e seguro são propagados — o corpo de erro da Evolution
      // pode ecoar telefone/payload e nunca vai para log ou resposta ao cliente.
      const record = asRecord(payload);
      const rawCode = asString(record?.code) ?? asString(record?.error);
      const code =
        rawCode && /^[A-Za-z0-9_.-]{1,64}$/.test(rawCode) ? rawCode : 'EVOLUTION_HTTP_ERROR';
      throw new EvolutionApiError(
        response.status,
        code,
        `Evolution API respondeu HTTP ${response.status}.`,
      );
    }
    return payload;
  }

  /**
   * Cria a instância do tenant (Baileys) já com o webhook de entrada apontando para o Birthub.
   * Instância já existente (403/409) não é erro para o adapter: devolve `created: false`.
   */
  async createInstance(
    instanceName: string,
    webhook?: EvolutionWebhookConfig,
  ): Promise<{ created: boolean }> {
    try {
      await this.request('POST', '/instance/create', {
        instanceName,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true,
        ...(webhook ? { webhook: webhookPayload(webhook) } : {}),
      });
      return { created: true };
    } catch (err) {
      if (err instanceof EvolutionApiError && (err.status === 403 || err.status === 409)) {
        return { created: false };
      }
      throw err;
    }
  }

  /**
   * (Re)aplica o webhook numa instância já existente — rotação de URL/segredo sem recriar a
   * instância (Eli R1). Payload conforme `webhook.schema.ts` da tag 2.3.8:
   * `{ webhook: { enabled, url, headers, byEvents, base64, events } }`. Idempotente.
   */
  async setWebhook(instanceName: string, webhook: EvolutionWebhookConfig): Promise<void> {
    await this.request('POST', `/webhook/set/${encodeURIComponent(instanceName)}`, {
      webhook: webhookPayload(webhook),
    });
  }

  /** Conecta a instância e devolve o QR (base64/data URL como a Evolution entregar) ou pairing code. */
  async connect(
    instanceName: string,
  ): Promise<{ qr: string | null; pairingCode: string | null }> {
    const payload = asRecord(
      await this.request('GET', `/instance/connect/${encodeURIComponent(instanceName)}`),
    );
    const qrcode = asRecord(payload?.qrcode);
    return {
      qr: asString(payload?.base64) ?? asString(qrcode?.base64) ?? asString(payload?.code),
      pairingCode: asString(payload?.pairingCode),
    };
  }

  async connectionState(instanceName: string): Promise<EvolutionConnectionState> {
    const payload = asRecord(
      await this.request('GET', `/instance/connectionState/${encodeURIComponent(instanceName)}`),
    );
    const instance = asRecord(payload?.instance);
    const state = asString(instance?.state) ?? asString(payload?.state);
    if (state === 'open' || state === 'connecting' || state === 'close') return state;
    throw new EvolutionApiError(502, 'EVOLUTION_INVALID_RESPONSE', 'Estado de conexão inválido.');
  }

  /** Equivalente ao `onWhatsApp` do Baileys: quais números têm WhatsApp e qual o JID. */
  async whatsappNumbers(
    instanceName: string,
    numbers: string[],
  ): Promise<EvolutionWhatsAppNumber[]> {
    const payload = await this.request(
      'POST',
      `/chat/whatsappNumbers/${encodeURIComponent(instanceName)}`,
      { numbers },
    );
    if (!Array.isArray(payload)) {
      throw new EvolutionApiError(
        502,
        'EVOLUTION_INVALID_RESPONSE',
        'Resposta de verificação de número inválida.',
      );
    }
    return payload.map((item) => {
      const record = asRecord(item);
      return {
        number: asString(record?.number) ?? '',
        exists: record?.exists === true,
        jid: asString(record?.jid),
      };
    });
  }

  /** Presença "composing" — cosmética; quem chama decide ignorar falha. */
  async sendPresence(instanceName: string, number: string): Promise<void> {
    await this.request('POST', `/chat/sendPresence/${encodeURIComponent(instanceName)}`, {
      number,
      presence: 'composing',
    });
  }

  /** Envia texto. Sem `key.id` na resposta não há prova de envio: é falha (502), não sucesso. */
  async sendText(
    instanceName: string,
    number: string,
    text: string,
  ): Promise<{ messageId: string }> {
    const payload = asRecord(
      await this.request('POST', `/message/sendText/${encodeURIComponent(instanceName)}`, {
        number,
        text,
      }),
    );
    const key = asRecord(payload?.key);
    const messageId = asString(key?.id);
    if (!messageId) {
      throw new EvolutionApiError(
        502,
        'EVOLUTION_INVALID_RESPONSE',
        'Evolution API não confirmou o envio (sem id da mensagem).',
      );
    }
    return { messageId };
  }

  /** Desconecta a sessão sem apagar a instância. */
  async logout(instanceName: string): Promise<void> {
    await this.request('DELETE', `/instance/logout/${encodeURIComponent(instanceName)}`);
  }

  /** Apaga a instância — só rollback/expurgo autorizado, nunca no disconnect normal. */
  async deleteInstance(instanceName: string): Promise<void> {
    await this.request('DELETE', `/instance/delete/${encodeURIComponent(instanceName)}`);
  }
}

/**
 * Cliente a partir do ambiente, ou `null` quando a Evolution não está configurada
 * (`EVOLUTION_API_URL`/`EVOLUTION_API_KEY` ausentes). Quem chama decide o erro de domínio.
 */
export function evolutionClientFromEnv(): EvolutionApiClient | null {
  const baseUrl = process.env.EVOLUTION_API_URL?.trim();
  const apiKey = process.env.EVOLUTION_API_KEY?.trim();
  if (!baseUrl || !apiKey) return null;
  return new EvolutionApiClient({ baseUrl, apiKey });
}

export function isEvolutionTransportEnabled(): boolean {
  return process.env.WHATSAPP_TRANSPORT?.trim().toLowerCase() === 'evolution';
}

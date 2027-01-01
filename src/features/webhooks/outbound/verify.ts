/**
 * Verificação de assinatura Standard Webhooks (formato do Svix):
 * HMAC-SHA256 sobre `${webhook-id}.${webhook-timestamp}.${payload}`,
 * segredo `whsec_<base64>`, header `webhook-signature: v1,<base64>`.
 * Para receptores nossos e para a prova sintética HMAC/replay. Agente 29 Lia.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface WebhookHeaders {
  'webhook-id': string;
  'webhook-timestamp': string;
  'webhook-signature': string;
}

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookVerificationError';
  }
}

function secretBytes(secret: string): Buffer {
  const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  return Buffer.from(raw, 'base64');
}

export function signPayload(
  secret: string,
  messageId: string,
  timestampSeconds: number,
  payload: string,
): string {
  const signed = `${messageId}.${timestampSeconds}.${payload}`;
  const signature = createHmac('sha256', secretBytes(secret))
    .update(signed)
    .digest('base64');
  return `v1,${signature}`;
}

/**
 * Verifica assinatura e janela de tempo (default 5 min, padrão Standard
 * Webhooks). Lança WebhookVerificationError em qualquer divergência.
 */
export function verifyWebhook(
  secret: string,
  headers: WebhookHeaders,
  payload: string,
  options: { toleranceSeconds?: number; nowSeconds?: number } = {},
): void {
  const timestamp = Number.parseInt(headers['webhook-timestamp'], 10);
  if (!Number.isFinite(timestamp)) {
    throw new WebhookVerificationError('webhook-timestamp inválido');
  }
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now - timestamp) > tolerance) {
    throw new WebhookVerificationError('webhook-timestamp fora da janela de tolerância');
  }
  const expected = signPayload(secret, headers['webhook-id'], timestamp, payload);
  const candidates = headers['webhook-signature'].split(' ').filter(Boolean);
  const ok = candidates.some((candidate) => {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (!ok) throw new WebhookVerificationError('assinatura inválida');
}

/**
 * Deduplicação de replay no receptor: mesmo webhook-id processa uma vez.
 * Em produção o conjunto é durável (tabela/Redis com TTL ≥ janela de retry);
 * aqui fica a semântica provada na prova sintética.
 */
export class ReplayGuard {
  private readonly seen = new Set<string>();

  /** true = primeira vez (processar); false = replay (ignorar com 2xx). */
  claim(messageId: string): boolean {
    if (this.seen.has(messageId)) return false;
    this.seen.add(messageId);
    return true;
  }
}

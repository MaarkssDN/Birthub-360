import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Assinatura HMAC dos webhooks de SAÍDA (Lia 29).
 *
 * Contrato: header `x-birthub-signature: t=<unix-seconds>,v1=<hex>` onde o HMAC-SHA256
 * é calculado sobre `"<t>.<corpo cru>"` — o timestamp entra no material assinado para
 * o receptor rejeitar replay fora da janela de tolerância, coisa que assinar só o corpo
 * (esquema legado do worker voice-hub) não permite distinguir de uma entrega nova.
 *
 * Fail-closed: segredo ausente/curto nunca produz assinatura "best-effort" nem webhook
 * sem assinatura — quem chama recebe erro e não envia. O mínimo de 16 caracteres espelha
 * MIN_WEBHOOK_SECRET_LENGTH de src/config/env.ts.
 */

export const OUTBOUND_WEBHOOK_SIGNATURE_HEADER = 'x-birthub-signature';
export const OUTBOUND_WEBHOOK_TIMESTAMP_HEADER = 'x-birthub-timestamp';
export const OUTBOUND_WEBHOOK_EVENT_ID_HEADER = 'x-birthub-event-id';

const MIN_SECRET_LENGTH = 16;
const DEFAULT_TOLERANCE_SECONDS = 300;

function assertUsableSecret(secret: unknown): asserts secret is string {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `Outbound webhook signing secret missing or too short (minimum ${MIN_SECRET_LENGTH} characters)`,
    );
  }
}

function assertTimestampSeconds(timestampSeconds: unknown): asserts timestampSeconds is number {
  if (
    typeof timestampSeconds !== 'number' ||
    !Number.isInteger(timestampSeconds) ||
    timestampSeconds <= 0
  ) {
    throw new Error('Outbound webhook timestamp must be a positive integer (unix seconds)');
  }
}

function hmacHex(secret: string, timestampSeconds: number, body: string): string {
  return createHmac('sha256', secret).update(`${timestampSeconds}.${body}`).digest('hex');
}

export interface SignedOutboundWebhook {
  timestampSeconds: number;
  /** Valor pronto para o header x-birthub-signature. */
  signatureHeader: string;
}

export function signOutboundWebhookBody(input: {
  body: string;
  secret: string;
  timestampSeconds: number;
}): SignedOutboundWebhook {
  assertUsableSecret(input.secret);
  assertTimestampSeconds(input.timestampSeconds);
  if (typeof input.body !== 'string') {
    throw new Error('Outbound webhook body must be the exact serialized string being sent');
  }
  const signature = hmacHex(input.secret, input.timestampSeconds, input.body);
  return {
    timestampSeconds: input.timestampSeconds,
    signatureHeader: `t=${input.timestampSeconds},v1=${signature}`,
  };
}

function parseSignatureHeader(
  header: unknown,
): { timestampSeconds: number; signatures: string[] } | null {
  if (typeof header !== 'string' || header.length === 0) return null;
  let timestampSeconds: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, ...rest] = part.trim().split('=');
    const value = rest.join('=');
    if (key === 't') {
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed <= 0) return null;
      timestampSeconds = parsed;
    } else if (key === 'v1' && /^[0-9a-f]{64}$/i.test(value)) {
      signatures.push(value.toLowerCase());
    }
  }
  if (timestampSeconds === null || signatures.length === 0) return null;
  return { timestampSeconds, signatures };
}

/**
 * Verificação para receptores/testes e para o futuro painel de entregas.
 * Aceita vários segredos (rotação: atual + anterior) e vários v1 no header.
 * Qualquer entrada malformada, segredo fraco ou timestamp fora da janela => false.
 */
export function verifyOutboundWebhookSignature(input: {
  body: string;
  signatureHeader: string;
  secrets: string[];
  nowSeconds: number;
  toleranceSeconds?: number;
}): boolean {
  if (typeof input.body !== 'string') return false;
  if (!Number.isFinite(input.nowSeconds)) return false;
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed) return false;

  const tolerance = positiveTolerance(input.toleranceSeconds);
  if (Math.abs(input.nowSeconds - parsed.timestampSeconds) > tolerance) return false;

  const usableSecrets = (input.secrets ?? []).filter(
    (secret): secret is string => typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH,
  );
  if (usableSecrets.length === 0) return false;

  for (const secret of usableSecrets) {
    const expected = Buffer.from(hmacHex(secret, parsed.timestampSeconds, input.body), 'hex');
    for (const candidate of parsed.signatures) {
      const candidateBuffer = Buffer.from(candidate, 'hex');
      if (
        candidateBuffer.length === expected.length &&
        timingSafeEqual(candidateBuffer, expected)
      ) {
        return true;
      }
    }
  }
  return false;
}

function positiveTolerance(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_TOLERANCE_SECONDS;
}

export const OUTBOUND_WEBHOOK_IDEMPOTENCY_HEADER = 'x-birthub-idempotency-key';

/**
 * Headers completos de uma entrega: assinatura HMAC (t.corpo), timestamp, id do
 * evento e chave de idempotência tenant-scoped — o receptor deduplica pela chave
 * e valida autenticidade/replay pela assinatura, sem depender do corpo parseado.
 * Evento/chave malformados ou segredo fraco abortam antes de qualquer envio.
 */
export function buildOutboundDeliveryHeaders(input: {
  body: string;
  secret: string;
  timestampSeconds: number;
  eventId: string;
  idempotencyKey: string;
}): Record<string, string> {
  if (typeof input.eventId !== 'string' || input.eventId.trim().length === 0) {
    throw new Error('Outbound webhook eventId is required');
  }
  if (!/^whk_[0-9a-f]{64}$/.test(input.idempotencyKey)) {
    throw new Error('Outbound webhook idempotency key must be a tenant-scoped whk_ key');
  }
  const signed = signOutboundWebhookBody(input);
  return {
    'content-type': 'application/json',
    [OUTBOUND_WEBHOOK_SIGNATURE_HEADER]: signed.signatureHeader,
    [OUTBOUND_WEBHOOK_TIMESTAMP_HEADER]: String(signed.timestampSeconds),
    [OUTBOUND_WEBHOOK_EVENT_ID_HEADER]: input.eventId.trim(),
    [OUTBOUND_WEBHOOK_IDEMPOTENCY_HEADER]: input.idempotencyKey,
  };
}

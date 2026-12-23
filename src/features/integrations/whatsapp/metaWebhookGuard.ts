import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  claimWebhookDelivery,
  type WebhookReplayCheck,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';

/**
 * Guard do webhook Meta Cloud API (WhatsApp) — fail-closed por construção.
 *
 * O guard compartilhado é deliberadamente fail-open para provedores legados; para a
 * Meta, assinatura HMAC é contrato documentado (X-Hub-Signature-256 sobre o corpo
 * cru com o app secret), então aqui: sem secret, sem header ou assinatura divergente
 * = rejeita. O fingerprint do claim é sempre tenant-scoped (organizationId entra no
 * hash e no namespace) para a entrega de um tenant nunca colidir/bloquear outro.
 * 'unavailable' (Redis fora) NÃO autoriza processar: o caller deve responder 503 e
 * deixar a Meta reentregar, em vez de processar sem dedupe.
 */
export function verifyMetaWhatsAppSignature(
  rawBody: Buffer | string,
  signatureHeader: string | null | undefined,
  appSecret: string | null | undefined,
): boolean {
  if (!appSecret || !signatureHeader?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const received = signatureHeader.slice('sha256='.length).trim().toLowerCase();
  if (received.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

export async function claimMetaWhatsAppDelivery(input: {
  organizationId: string;
  eventId: string;
  signatureHeader: string;
}): Promise<WebhookReplayCheck> {
  const { organizationId, eventId, signatureHeader } = input;
  if (!organizationId.trim() || !eventId.trim() || !signatureHeader.trim()) {
    return 'unavailable';
  }
  const fingerprint = webhookDeliveryFingerprint(
    'meta-whatsapp',
    organizationId,
    eventId,
    signatureHeader,
  );
  return claimWebhookDelivery(`meta-whatsapp:${organizationId}`, fingerprint);
}

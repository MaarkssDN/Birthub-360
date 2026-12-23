import { createHmac, timingSafeEqual } from 'node:crypto';
import { validateWebhookTimestamp } from '../../../shared/security/webhookReplayGuard.js';

/**
 * Verificação de assinatura do Chatwoot — lógica pura, sem env/rede, mesmo raciocínio de
 * separação de birthVoice.helpers.ts (a verificação é a parte crítica de segurança e precisa ser
 * testável isoladamente).
 *
 * Esquema documentado pelo Chatwoot: cada entrega carrega os headers `X-Chatwoot-Signature`
 * (`sha256=` + HMAC-SHA256 hex) e `X-Chatwoot-Timestamp` (epoch em segundos), e a assinatura é
 * calculada sobre `"{timestamp}.{corpo cru}"` — não só o corpo, diferente do esquema usado pelo
 * Birth Voices Hub/3CX neste projeto.
 */

const SIGNATURE_PREFIX = 'sha256=';

/** Janela de tolerância para o timestamp assinado — mesma ordem de grandeza usada em outros
 * lugares deste projeto para "recente o bastante para confiar" (ver DEFAULT_MAX_SKEW abaixo). */
const DEFAULT_MAX_SKEW_SECONDS = 5 * 60;

export interface ChatwootSignatureInput {
  rawBody: Buffer;
  signatureHeader: string | undefined;
  timestampHeader: string | undefined;
  secret: string;
  /** Injetável só para teste determinístico — em produção é sempre `Date.now()`. */
  nowMs?: number;
  maxSkewSeconds?: number;
}

/**
 * Confere a assinatura HMAC do Chatwoot sobre `"{timestamp}.{corpo cru}"` e rejeita timestamps
 * fora da janela de tolerância — diferente dos outros webhooks deste projeto (Birth Voices/3CX),
 * o Chatwoot realmente envia um timestamp assinado, então dá para checar frescor aqui em vez de
 * confiar só no replay guard genérico (ver webhookReplayGuard.ts).
 */
export function isValidChatwootSignature({
  rawBody,
  signatureHeader,
  timestampHeader,
  secret,
  nowMs = Date.now(),
  maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS,
}: ChatwootSignatureInput): boolean {
  if (!signatureHeader || !timestampHeader) return false;
  if (!signatureHeader.startsWith(SIGNATURE_PREFIX)) return false;

  const tsValidation = validateWebhookTimestamp(timestampHeader, maxSkewSeconds, nowMs);
  if (!tsValidation.valid) return false;

  const signedPayload = `${timestampHeader}.${rawBody.toString('utf8')}`;
  const expectedHex = createHmac('sha256', secret).update(signedPayload).digest('hex');
  const expected = Buffer.from(SIGNATURE_PREFIX + expectedHex, 'utf8');
  const received = Buffer.from(signatureHeader, 'utf8');

  // timingSafeEqual lança quando os tamanhos diferem, então o comprimento é comparado antes.
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Subconjunto do payload de evento do Chatwoot que este webhook de fato usa hoje (só log). */
export interface ChatwootWebhookEvent {
  event?: string;
  conversation?: { id?: number; inbox_id?: number } | null;
  message?: { id?: number } | null;
  account?: { id?: number } | null;
}

export type ChatwootEventShapeValidation =
  | { valid: true; event: ChatwootWebhookEvent }
  | { valid: false; reason: string };

function isPositiveIntegerId(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * Valida a FORMA do evento antes de qualquer claim/log de sucesso.
 *
 * Sem isto, um corpo assinado mas vazio/malformado (`{}`, ids como string,
 * account ausente) retornava 200 'logged': falso sucesso — e sem
 * `account.id` não há como mapear o evento para um tenant, então aceitá-lo
 * só esconde perda de evento. Ids presentes precisam ser inteiros positivos;
 * campos desconhecidos são ignorados (compatível com evolução do provedor).
 */
export function validateChatwootEventShape(payload: unknown): ChatwootEventShapeValidation {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'payload-nao-objeto' };
  }
  const event = payload as ChatwootWebhookEvent;
  if (typeof event.event !== 'string' || event.event.trim().length === 0) {
    return { valid: false, reason: 'event-ausente' };
  }
  if (!isPositiveIntegerId(event.account?.id)) {
    return { valid: false, reason: 'account-id-invalido' };
  }
  if (event.conversation != null) {
    if (!isPositiveIntegerId(event.conversation.id)) {
      return { valid: false, reason: 'conversation-id-invalido' };
    }
    if (event.conversation.inbox_id != null && !isPositiveIntegerId(event.conversation.inbox_id)) {
      return { valid: false, reason: 'inbox-id-invalido' };
    }
  }
  if (event.message != null && !isPositiveIntegerId(event.message.id)) {
    return { valid: false, reason: 'message-id-invalido' };
  }
  return { valid: true, event };
}

/**
 * Resolve o tenant de um evento Chatwoot pelo `account.id`.
 *
 * Conta desconhecida retorna `null` (quarentena): nunca cai num tenant
 * padrão nem no primeiro da lista — evento de conta não mapeada gravado no
 * tenant errado é vazamento cross-tenant. O mapa em si (de onde vem, quem
 * cadastra) é decisão de produto/configuração fora deste helper puro.
 */
export function resolveChatwootOrganizationId(
  accountId: number | undefined | null,
  accountToOrganization: ReadonlyMap<number, string>,
): string | null {
  if (!isPositiveIntegerId(accountId)) return null;
  const organizationId = accountToOrganization.get(accountId as number);
  return organizationId && organizationId.trim().length > 0 ? organizationId : null;
}

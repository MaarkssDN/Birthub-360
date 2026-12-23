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
  /** Direção da mensagem ('incoming' | 'outgoing' | 'activity' | 'template'). */
  message_type?: string;
  /** Nota interna do atendente — nunca é mensagem do cliente. */
  private?: boolean;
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
  // Direção/nota privada malformadas não podem virar classificação por
  // suposição: 'private: "false"' (string) é truthy e esconderia mensagem
  // do cliente como nota interna; message_type não-string idem.
  if (
    event.message_type != null &&
    (typeof event.message_type !== 'string' || event.message_type.trim().length === 0)
  ) {
    return { valid: false, reason: 'message-type-invalido' };
  }
  if (event.private != null && typeof event.private !== 'boolean') {
    return { valid: false, reason: 'private-invalido' };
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

/** Eventos de webhook documentados pelo Chatwoot que este inbox reconhece. */
export const KNOWN_CHATWOOT_EVENTS = new Set([
  'conversation_created',
  'conversation_updated',
  'conversation_status_changed',
  'conversation_typing_on',
  'conversation_typing_off',
  'message_created',
  'message_updated',
  'contact_created',
  'contact_updated',
  'webwidget_triggered',
]);

export function isKnownChatwootEvent(event: string | undefined): boolean {
  return typeof event === 'string' && KNOWN_CHATWOOT_EVENTS.has(event);
}

export type ChatwootEventAction =
  | 'inbound-message'
  | 'agent-message'
  | 'private-note'
  | 'conversation-opened'
  | 'conversation-updated'
  | 'ignore';

interface ChatwootClassifiableEvent {
  event?: string;
  message_type?: string;
  private?: boolean;
}

/**
 * Classifica o que o inbox deve fazer com o evento. Sem isto, toda
 * `message_created` parece cliente esperando resposta — inclusive a
 * resposta do próprio atendente (`outgoing`), nota interna (`private`) e
 * mensagem de sistema (`activity`), que reabririam SLA/fila à toa e podem
 * gerar loop (resposta automática disparada pela própria resposta).
 * Direção desconhecida em message_created é tratada como inbound (não
 * perder cliente por campo novo do provedor).
 */
export interface ChatwootMemoryReplayGuard {
  claim(fingerprint: string, nowMs?: number): 'fresh' | 'replay';
}

/**
 * Fallback de dedupe em memória para quando o replay guard compartilhado
 * (Redis) está indisponível/não configurado.
 *
 * O guard genérico é fail-open por decisão documentada (webhookReplayGuard.ts:
 * perder entrega legítima é pior que reprocessar) e REDIS_URL é opcional —
 * mas, sem fallback, `unavailable` era tratado igual a `fresh` e a mesma
 * entrega reenviada passava de novo em silêncio, com outcome de sucesso
 * indistinguível de entrega protegida. Este guard local mantém a
 * disponibilidade (não rejeita entrega legítima) e ainda barra o replay
 * dentro da janela, na mesma ordem de grandeza do TTL do Redis (30 min).
 *
 * Limite honesto: é por processo — restart perde os claims e instâncias
 * distintas não compartilham estado. Não substitui o Redis; é o modo
 * degradado declarado, não a garantia distribuída.
 */
export function createChatwootMemoryReplayGuard(
  ttlMs: number = 30 * 60 * 1000,
  maxEntries: number = 10_000,
): ChatwootMemoryReplayGuard {
  const claims = new Map<string, number>();
  return {
    claim(fingerprint: string, nowMs: number = Date.now()): 'fresh' | 'replay' {
      const expiresAt = claims.get(fingerprint);
      if (expiresAt !== undefined && expiresAt > nowMs) return 'replay';
      if (expiresAt !== undefined) claims.delete(fingerprint);
      if (claims.size >= maxEntries) {
        for (const [key, expiry] of claims) {
          if (expiry <= nowMs) claims.delete(key);
        }
        // Teto de memória: sem isto, flood de fingerprints distintos
        // cresceria o mapa sem limite durante uma queda longa do Redis.
        while (claims.size >= maxEntries) {
          const oldest = claims.keys().next().value;
          if (oldest === undefined) break;
          claims.delete(oldest);
        }
      }
      claims.set(fingerprint, nowMs + ttlMs);
      return 'fresh';
    },
  };
}

export function classifyChatwootEvent(event: ChatwootClassifiableEvent): ChatwootEventAction {
  switch (event.event) {
    case 'message_created':
    case 'message_updated':
      if (event.private === true) return 'private-note';
      if (event.message_type === 'outgoing') return 'agent-message';
      if (event.message_type === 'activity' || event.message_type === 'template') return 'ignore';
      return 'inbound-message';
    case 'conversation_created':
    case 'webwidget_triggered':
      return 'conversation-opened';
    case 'conversation_updated':
    case 'conversation_status_changed':
    case 'contact_created':
    case 'contact_updated':
      return 'conversation-updated';
    default:
      return 'ignore';
  }
}

import { createHash } from 'node:crypto';
import { logger } from '../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../lib/queue/redis.js';

/**
 * Dedupe de entrega de webhook (THREAT_MODEL.md, seção 3 — Replay Attack, gap "não mitigado").
 *
 * O HMAC (birth-voice/3cx) e a comparação de segredo em tempo constante (voice-result/bitrix) já
 * impedem *forjar* uma entrega — provam quem enviou. Nenhum dos dois impede que uma entrega
 * legítima, capturada em trânsito ou nos logs de um proxy, seja reenviada depois por um atacante:
 * a assinatura/segredo continuam válidos porque o corpo não mudou.
 *
 * Este guard fecha essa lacuna sem exigir um header de timestamp/nonce que os provedores (Birth
 * Voices Hub, 3CX, Bland AI, Bitrix24) não enviam hoje — nenhum deles documenta um desses no
 * payload, então um "rejeitar fora da janela" real dependeria de inventar um contrato que essas
 * integrações não seguem. Em vez disso, o fingerprint É o nonce: um hash determinístico do que
 * prova a entrega (assinatura HMAC já calculada, ou segredo+corpo) mais o identificador do evento
 * já extraído por cada handler. Duas entregas com o mesmo fingerprint só existem quando (a) é a
 * mesma entrega reenviada pelo provedor após uma falha nossa (5xx) — caso em que os handlers já
 * têm sua própria idempotência de negócio (marcador em Activity/Note) e reprocessar é seguro; ou
 * (b) é uma entrega capturada e reenviada por terceiro — caso em que este guard barra antes de
 * qualquer efeito colateral (WhatsApp automático, escrita no CRM).
 *
 * TTL de 30 minutos (mesma ordem de grandeza de `claimAutomationTrigger`, já validada neste
 * projeto): cobre o intervalo real de retry dos provedores sem reter estado indefinidamente. Uma
 * entrega capturada e reenviada depois da janela não é bloqueada por este guard — nesse ponto o
 * risco residual documentado em THREAT_MODEL.md continua existindo; fechar isso por completo
 * exigiria um contrato de timestamp que nenhum provedor aqui oferece.
 *
 * Fail-open quando o Redis está indisponível/não configurado: negar uma entrega legítima de
 * webhook (perder resultado de ligação, atualização de lead) é pior do que, raramente, deixar
 * passar uma entrega já processada — mesmo raciocínio de `automation-idempotency.service.ts`.
 */

const KEY_PREFIX = 'webhook:replay:';
export const WEBHOOK_REPLAY_TTL_SECONDS = 30 * 60;

export type WebhookReplayCheck = 'fresh' | 'replay' | 'unavailable';

export interface WebhookTimestampValidation {
  valid: boolean;
  reason?: 'missing' | 'malformed' | 'expired' | 'future';
  skewSeconds?: number;
}

/**
 * Valida a janela temporal de um timestamp assinado/fornecido em header de webhook.
 * Tolerância padrão: 5 minutos (300s).
 */
export function validateWebhookTimestamp(
  timestampHeader: string | number | undefined | null,
  maxSkewSeconds: number = 5 * 60,
  nowMs: number = Date.now(),
): WebhookTimestampValidation {
  if (timestampHeader === undefined || timestampHeader === null) {
    return { valid: true, reason: 'missing' };
  }
  // FIX-AUTH-104: fora de string/number não coage (array/objeto/boolean com
  // valueOf não vira timestamp), e número não finito é malformado — NaN
  // validava porque toda comparação com NaN é falsa.
  if (typeof timestampHeader !== 'string' && typeof timestampHeader !== 'number') {
    return { valid: false, reason: 'malformed' };
  }
  if (typeof timestampHeader === 'string' && timestampHeader.trim() === '') {
    return { valid: true, reason: 'missing' };
  }

  let epochSeconds: number;
  if (typeof timestampHeader === 'number') {
    if (!Number.isFinite(timestampHeader)) {
      return { valid: false, reason: 'malformed' };
    }
    epochSeconds = timestampHeader > 1e11 ? timestampHeader / 1000 : timestampHeader;
  } else {
    const trimmed = timestampHeader.trim();
    // Epoch só na forma decimal — '0x…'/'1e9' não são timestamp de provedor.
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const asNum = Number(trimmed);
      epochSeconds = asNum > 1e11 ? asNum / 1000 : asNum;
    } else {
      const parsedDate = new Date(trimmed).getTime();
      if (Number.isNaN(parsedDate)) {
        return { valid: false, reason: 'malformed' };
      }
      epochSeconds = parsedDate / 1000;
    }
  }
  if (!Number.isFinite(epochSeconds)) {
    return { valid: false, reason: 'malformed' };
  }

  // Tolerância/relógio inválidos não desligam a janela: caem no padrão.
  const tolerance =
    Number.isFinite(maxSkewSeconds) && maxSkewSeconds >= 0 ? maxSkewSeconds : 5 * 60;
  const nowSeconds = (Number.isFinite(nowMs) ? nowMs : Date.now()) / 1000;
  if (!Number.isFinite(maxSkewSeconds) || maxSkewSeconds < 0) {
    // maxSkew NaN tornaria toda comparação falsa e aceitaria qualquer idade.
    return { valid: false, reason: 'malformed' };
  }
  const nowSeconds = nowMs / 1000;
  const skew = nowSeconds - epochSeconds;
  const absSkew = Math.abs(skew);

  if (absSkew > tolerance) {
    return {
      valid: false,
      reason: skew > 0 ? 'expired' : 'future',
      skewSeconds: Math.round(absSkew),
    };
  }

  return { valid: true, skewSeconds: Math.round(absSkew) };
}

/**
 * Fingerprint determinístico — ver justificativa acima sobre por que isto faz o papel do nonce.
 * FIX-AUTH-104: tupla JSON sem ambiguidade de separador (('a:b','c') ≠ ('a','b:c'),
 * mesma classe da FIX-AUTH-103) e sem parte válida retorna '' — nunca um hash
 * constante compartilhado entre entregas distintas; `claimWebhookDelivery`
 * trata '' como indisponível (fail-open documentado) em vez de replay falso.
 */
export function webhookDeliveryFingerprint(...parts: Array<string | null | undefined>): string {
  const validParts = parts.filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  );
  if (validParts.length === 0) return '';
  return createHash('sha256').update(JSON.stringify(validParts)).digest('hex');
  // Comprimento prefixado por parte: join(':') puro colide ('a:b','c') com
  // ('a','b:c'), e filtrar vazios desloca as posições. Parte ausente vira
  // marcador explícito, nunca some da identidade.
  const encoded = parts
    .map((part) => (part ? `${part.length}:${part}` : '-1:'))
    .join('|');
  return createHash('sha256').update(encoded).digest('hex');
}

/**
 * Reivindica esta entrega uma única vez dentro da janela de TTL.
 * - `fresh`: primeira vez que este fingerprint é visto — segue para o processamento normal.
 * - `replay`: já visto antes na janela — o chamador deve responder 200 sem reprocessar (mesma
 *   resposta que o provedor recebeu da entrega original, evitando reentrega infinita).
 * - `unavailable`: Redis indisponível/não configurado — segue processando (fail-open).
 */
/** Namespace/fingerprint vazios ou com ':' colidiriam entre provedores. */
function isValidClaimKey(namespace: string, fingerprint: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(namespace) && fingerprint.trim().length > 0;
}

export async function claimWebhookDelivery(
  namespace: string,
  fingerprint: string,
  ttlSeconds: number = WEBHOOK_REPLAY_TTL_SECONDS,
): Promise<WebhookReplayCheck> {
  // FIX-AUTH-104: namespace/fingerprint fora da forma (vazio, não-string ou com
  // ':' — que tornaria a chave ambígua entre namespaces) não reivindicam chave
  // compartilhada; sem fingerprint confiável vale o fail-open documentado.
  const isKeyPart = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && !value.includes(':');
  if (!isKeyPart(namespace) || !isKeyPart(fingerprint)) return 'unavailable';
  if (!redisConfigured) return 'unavailable';
  // TTL inválido cairia em erro do Redis (EX) e viraria fail-open: usa o padrão.
  const ttl =
    Number.isInteger(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds : WEBHOOK_REPLAY_TTL_SECONDS;
  if (
    !/^[A-Za-z0-9._-]+$/.test(namespace) ||
    !fingerprint ||
    fingerprint.trim().length === 0 ||
    !Number.isFinite(ttlSeconds) ||
    ttlSeconds <= 0
  ) {
    // Namespace/fingerprint vazios ou com ':' colidiriam entre provedores;
    // TTL inválido cairia em fail-open silencioso. Fail-open sem reivindicar.
    logger.error({ namespace }, 'claimWebhookDelivery: namespace/fingerprint/ttl inválidos.');
  if (!isValidClaimKey(namespace, fingerprint)) {
    logger.error({ namespace }, 'claimWebhookDelivery: namespace/fingerprint inválidos.');
    return 'unavailable';
  }
  try {
    const result = await cacheConnection.set(
      `${KEY_PREFIX}${namespace}:${fingerprint}`,
      '1',
      'EX',
      ttl,
      Math.max(1, Math.floor(ttlSeconds)),
      'NX',
    );
    return result === 'OK' ? 'fresh' : 'replay';
  } catch (err: any) {
    logger.warn(
      { err, namespace },
      'Redis indisponível para dedupe de entrega de webhook; processando sem proteção de replay.',
    );
    return 'unavailable';
  }
}

/**
 * Libera um claim feito por `claimWebhookDelivery` quando o processamento NÃO foi aceito
 * (ex.: enqueue falhou e o handler respondeu 5xx). Sem isto, o retry legítimo do provedor com
 * o mesmo corpo seria descartado como replay e o evento se perderia. Só deve ser chamado pelo
 * handler que fez o claim, antes de qualquer efeito colateral de negócio.
 * Libera um claim feito por `claimWebhookDelivery` quando o processamento falhou e o
 * provedor vai reentregar (5xx). Sem isto, o retry legitimo cai como `replay` e o evento
 * se perde. So chamar para claim `fresh` desta entrega.
 */
export async function releaseWebhookDelivery(
  namespace: string,
  fingerprint: string,
): Promise<void> {
  if (!redisConfigured) return;
  if (!isValidClaimKey(namespace, fingerprint)) {
    // Nunca apagar claim de outro provedor via ':' no namespace.
    logger.error({ namespace }, 'releaseWebhookDelivery: namespace/fingerprint inválidos.');
    return;
  }
  try {
    await cacheConnection.del(`${KEY_PREFIX}${namespace}:${fingerprint}`);
  } catch (err: any) {
    logger.warn(
      { err, namespace },
      'Redis indisponível para liberar claim de webhook; TTL fará a limpeza.',
    );
  }
}

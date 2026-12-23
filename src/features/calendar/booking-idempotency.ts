/**
 * Idempotência do POST público de agendamento (R7): duplo submit/replay com
 * a mesma Idempotency-Key devolve o mesmo agendamento, sem duplicar
 * Lead/Activity. Módulo puro — quem persiste a chave (com TTL) é o wiring;
 * aqui só validação da chave e fingerprint do payload para detectar replay
 * com payload diferente (conflito, não replay).
 */
import { createHash } from 'node:crypto';

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function isValidIdempotencyKey(key: unknown): key is string {
  return typeof key === 'string' && KEY_PATTERN.test(key);
}

/** Escopo da chave: mesma chave em outra org/link é outra operação. */
export function idempotencyScope(organizationId: string, slug: string, key: string): string {
  return createHash('sha256').update(`${organizationId}:${slug}:${key}`).digest('hex');
}

export interface BookingPayloadFingerprintInput {
  date: string;
  time: string;
  email: string;
  name: string;
}

/** Fingerprint estável do payload essencial (e-mail normalizado). */
export function bookingPayloadFingerprint(input: BookingPayloadFingerprintInput): string {
  const normalized = [
    input.date,
    input.time,
    input.email.trim().toLowerCase(),
    input.name.trim().toLowerCase(),
  ].join('|');
  return createHash('sha256').update(normalized).digest('hex');
}

export type IdempotencyDecision = 'proceed' | 'replay' | 'conflict';

/**
 * Decide a partir do registro existente (null = primeira vez): mesmo
 * fingerprint = replay do resultado original; diferente = conflito (a rota
 * responde 409 sem criar nada).
 */
export function decideIdempotency(
  existingFingerprint: string | null,
  fingerprint: string,
): IdempotencyDecision {
  if (existingFingerprint === null) return 'proceed';
  return existingFingerprint === fingerprint ? 'replay' : 'conflict';
}

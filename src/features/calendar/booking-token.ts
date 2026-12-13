/**
 * Token opaco do visitante para cancelar/reagendar (Fatia 3 do booking
 * nativo, R7). Módulo puro: o segredo é injetado por quem chama (custódia
 * fora daqui), nada é persistido neste módulo.
 *
 * Formato: base64url(JSON {b: bookingId, o: organizationId, e: expiresAtMs,
 * n: nonce}) + '.' + base64url(HMAC-SHA256). O nonce permite rotação: após
 * reagendar, um token novo é emitido e o antigo só é invalidado quando quem
 * chama persiste o nonce vigente (hash em repouso) — sem essa persistência,
 * tokens antigos seguem válidos até expirar, limitação declarada do desenho.
 * Verificação em tempo constante; qualquer malformação/expiração devolve
 * null (a rota responde 404, sem vazar existência).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface BookingTokenPayload {
  bookingId: string;
  organizationId: string;
  expiresAt: Date;
  nonce: string;
}

function base64url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

function sign(payloadPart: string, secret: string): string {
  return base64url(createHmac('sha256', secret).update(payloadPart).digest());
}

export function createBookingToken(
  input: { bookingId: string; organizationId: string; expiresAt: Date; nonce?: string },
  secret: string,
): string {
  if (!secret) throw new Error('booking token: segredo ausente');
  const payload = {
    b: input.bookingId,
    o: input.organizationId,
    e: input.expiresAt.getTime(),
    n: input.nonce ?? base64url(randomBytes(12)),
  };
  const payloadPart = base64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  return `${payloadPart}.${sign(payloadPart, secret)}`;
}

export function verifyBookingToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): BookingTokenPayload | null {
  if (!secret || typeof token !== 'string') return null;
  const [payloadPart, signature, ...rest] = token.split('.');
  if (!payloadPart || !signature || rest.length > 0) return null;

  const expected = Buffer.from(sign(payloadPart, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as {
      b?: unknown;
      o?: unknown;
      e?: unknown;
      n?: unknown;
    };
    if (
      typeof payload.b !== 'string' ||
      typeof payload.o !== 'string' ||
      typeof payload.e !== 'number' ||
      typeof payload.n !== 'string'
    ) {
      return null;
    }
    if (payload.e <= now.getTime()) return null;
    return {
      bookingId: payload.b,
      organizationId: payload.o,
      expiresAt: new Date(payload.e),
      nonce: payload.n,
    };
  } catch {
    return null;
  }
}

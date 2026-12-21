import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token público de gerenciar agendamento (cancelar/reagendar, R7): assinado
 * HMAC-SHA256 com separação de domínio sobre o segredo do servidor, expira
 * no início da reunião e carrega só o id da Activity — sem PII no token.
 * Limites honestos: sem persistência não há revogação individual (rotação =
 * trocar o segredo invalida todos); chave dedicada de custódia própria é
 * decisão pendente (Safira) — hoje deriva do segredo de auth existente.
 */

const DOMAIN = 'birthhub360:booking-manage:v1';

function deriveKey(secret: string): Buffer {
  return createHmac('sha256', secret).update(DOMAIN).digest();
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', deriveKey(secret)).update(payload).digest('base64url');
}

export interface BookingManageToken {
  token: string;
  expiresAt: string;
}

export function issueBookingManageToken(
  activityId: string,
  meetingStart: Date,
  secret: string | undefined,
): BookingManageToken | null {
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({ activityId, exp: Math.floor(meetingStart.getTime() / 1000) }),
  ).toString('base64url');
  return {
    token: `${payload}.${sign(payload, secret)}`,
    expiresAt: meetingStart.toISOString(),
  };
}

export function verifyBookingManageToken(
  token: string,
  secret: string | undefined,
  now: Date = new Date(),
): { activityId: string } | null {
  if (!secret || !token.includes('.')) return null;
  const [payload, signature] = token.split('.', 2);
  const expected = sign(payload, secret);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      activityId?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.activityId !== 'string' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp * 1000 <= now.getTime()) return null;
    return { activityId: parsed.activityId };
  } catch {
    return null;
  }
}

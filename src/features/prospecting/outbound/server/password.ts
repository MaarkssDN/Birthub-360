import crypto from 'node:crypto';

/**
 * FIX-AUTH-7-20261216 (Nera 96) — verificação de senha do login outbound legado
 * (módulo fechado em produção; hardening para não reabrir com os furos antigos):
 * - comparação de senha legada em texto claro era `===` (timing leak) → agora
 *   compara digests SHA-256 com timingSafeEqual;
 * - usuário inexistente retornava na hora, enquanto senha errada pagava um scrypt
 *   (enumeração por tempo) → `verifyDummyPassword` paga o mesmo custo;
 * - senha sem teto de tamanho alimentava scryptSync (DoS) → teto de 256 chars.
 * A migração oportunista para hash continua em auth.routes.ts; o destino final
 * segue sendo migrar o módulo para o Better Auth canônico antes de reabrir.
 */
export const SCRYPT_PREFIX = 'scrypt$';
export const MAX_PASSWORD_LENGTH = 256;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${hash}`;
}

export function verifyHashedPassword(password: string, stored: string): boolean {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  const parts = stored.slice(SCRYPT_PREFIX.length).split('$');
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const hashBuffer = Buffer.from(hashHex, 'hex');
  const candidate = crypto.scryptSync(password, salt, 64);
  return candidate.length === hashBuffer.length && crypto.timingSafeEqual(candidate, hashBuffer);
}

/** Comparação em tempo constante para a senha legada ainda em texto claro. */
export function verifyLegacyPlaintextPassword(password: string, stored: string): boolean {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH || !stored) {
    return false;
  }
  const candidate = crypto.createHash('sha256').update(password).digest();
  const expected = crypto.createHash('sha256').update(stored).digest();
  return crypto.timingSafeEqual(candidate, expected);
}

const DUMMY_STORED_HASH = `${SCRYPT_PREFIX}${'0'.repeat(32)}$${'0'.repeat(128)}`;

/** Paga o custo de um scrypt sem revelar se o usuário existe. Sempre false. */
export function verifyDummyPassword(password: string): boolean {
  const candidate = typeof password === 'string' ? password.slice(0, MAX_PASSWORD_LENGTH) : '';
  verifyHashedPassword(candidate, DUMMY_STORED_HASH);
  return false;
}

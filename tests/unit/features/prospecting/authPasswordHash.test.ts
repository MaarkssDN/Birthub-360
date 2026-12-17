import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  SCRYPT_PREFIX,
  verifyHashedPassword,
} from '../../../../src/features/prospecting/outbound/server/routes/auth.routes.js';

describe('prospecting auth password hash (scrypt assíncrono)', () => {
  it('hash novo verifica e senha errada falha', async () => {
    const stored = await hashPassword('Senha@123');
    expect(stored.startsWith(SCRYPT_PREFIX)).toBe(true);
    await expect(verifyHashedPassword('Senha@123', stored)).resolves.toBe(true);
    await expect(verifyHashedPassword('outra', stored)).resolves.toBe(false);
  });

  it('hash legado gravado com scryptSync continua verificando', async () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const legacy = `${SCRYPT_PREFIX}${salt}$${crypto.scryptSync('Senha@123', salt, 64).toString('hex')}`;
    await expect(verifyHashedPassword('Senha@123', legacy)).resolves.toBe(true);
  });

  it('formato inválido retorna false sem lançar', async () => {
    await expect(verifyHashedPassword('x', `${SCRYPT_PREFIX}semhash`)).resolves.toBe(false);
  });
});

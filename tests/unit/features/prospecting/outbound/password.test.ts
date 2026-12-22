/**
 * FIX-AUTH-7-20261216 (Nera 96) — verificação de senha do outbound legado:
 * tempo constante no texto claro, dummy scrypt anti-enumeração e teto anti-DoS.
 */
import { describe, expect, it } from 'vitest';

import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  SCRYPT_PREFIX,
  verifyDummyPassword,
  verifyHashedPassword,
  verifyLegacyPlaintextPassword,
} from '@/features/prospecting/outbound/server/password';

describe('verifyLegacyPlaintextPassword', () => {
  it('aceita a senha exata e rejeita errada/vazia', () => {
    expect(verifyLegacyPlaintextPassword('segredo-123', 'segredo-123')).toBe(true);
    expect(verifyLegacyPlaintextPassword('segredo-124', 'segredo-123')).toBe(false);
    expect(verifyLegacyPlaintextPassword('', 'segredo-123')).toBe(false);
    expect(verifyLegacyPlaintextPassword('segredo-123', '')).toBe(false);
  });

  it('rejeita senha acima do teto sem comparar', () => {
    const huge = 'a'.repeat(MAX_PASSWORD_LENGTH + 1);
    expect(verifyLegacyPlaintextPassword(huge, huge)).toBe(false);
  });
});

describe('verifyHashedPassword', () => {
  it('roundtrip hash/verificação e rejeição de senha errada', () => {
    const stored = hashPassword('segredo-123');
    expect(stored.startsWith(SCRYPT_PREFIX)).toBe(true);
    expect(verifyHashedPassword('segredo-123', stored)).toBe(true);
    expect(verifyHashedPassword('outra', stored)).toBe(false);
  });

  it('rejeita stored malformado e senha acima do teto', () => {
    expect(verifyHashedPassword('x', `${SCRYPT_PREFIX}sem-hash`)).toBe(false);
    expect(verifyHashedPassword('a'.repeat(MAX_PASSWORD_LENGTH + 1), hashPassword('x'))).toBe(
      false,
    );
  });
});

describe('verifyDummyPassword', () => {
  it('sempre false, inclusive com entrada não-string ou gigante', () => {
    expect(verifyDummyPassword('qualquer')).toBe(false);
    expect(verifyDummyPassword('a'.repeat(10_000))).toBe(false);
    expect(verifyDummyPassword(undefined as unknown as string)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { generateTempPassword } from '../../../../src/features/team/services/team.service.js';

describe('generateTempPassword', () => {
  it('gera 12 caracteres do alfabeto legível + sufixo "!A1"', () => {
    const pw = generateTempPassword();
    expect(pw).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789]{12}!A1$/);
  });

  it('não repete entre chamadas e não usa caracteres ambíguos (0 O 1 l I)', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const pw = generateTempPassword();
      seen.add(pw);
      expect(pw.slice(0, 12)).not.toMatch(/[0O1lI]/);
    }
    expect(seen.size).toBe(200);
  });
});

import { describe, expect, it } from 'vitest';
import {
  isAllowedWhilePasswordChangeRequired,
  isPasswordChangeRequired,
} from '../must-change-password.js';

// FIX-AUTH-154 (C08/B-03, Nera 96): a flag de troca obrigatória fora da
// forma canônica liberava a API com a senha temporária ('TRUE', ' true ',
// '1', 2, [], {} não eram true/'true'/1). Só falso canônico libera.
describe('must-change-password (FIX-AUTH-154)', () => {
  it('libera somente falso canônico e usuário legado sem a propriedade', () => {
    for (const value of [false, null, undefined, 0, '0', 'false', ' FALSE ']) {
      expect(isPasswordChangeRequired(value), String(value)).toBe(false);
    }
  });

  it('bloqueia true e toda variante registrada/desserializada da flag', () => {
    for (const value of [true, 'true', 'TRUE', ' true ', '1', 1, 2, '', 'yes', [], {}, Number.NaN]) {
      expect(isPasswordChangeRequired(value), String(value)).toBe(true);
    }
  });

  it('allowlist exata segue valendo e URL malformada nunca libera', () => {
    expect(isAllowedWhilePasswordChangeRequired('/api/auth/change-password')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/auth/sign-out?x=1')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/auth/change-password-evil')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('/api/leads')).toBe(false);
    for (const value of [undefined, null, 42, {}, []]) {
      expect(isAllowedWhilePasswordChangeRequired(value)).toBe(false);
    }
  });
});

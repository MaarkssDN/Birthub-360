import { describe, expect, it } from 'vitest';
import { toE164BR } from '../phone.js';

describe('FIX-CADENCIAS-40 — telefone copiado', () => {
  it('dígitos fullwidth/zero-width casam a forma limpa; só-invisível é ausente', () => {
    expect(toE164BR('（１１） ９８７６５-４３２１')).toBe('+5511987654321');
    expect(toE164BR('+５５ 11 98765\u200b-4321')).toBe('+5511987654321');
    expect(toE164BR('\u200b\ufeff')).toBeNull();
  });
});

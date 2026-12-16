import { describe, expect, it } from 'vitest';
import { roundMoney, sanitizeMoneyAmount } from '../application/shared/mathUtils.js';

describe('roundMoney — arredondamento monetário decimal-exato', () => {
  it('half-away-from-zero simétrico, imune ao erro binário clássico', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(-2.675)).toBe(-2.68);
    expect(roundMoney(0.125)).toBe(0.13);
    expect(roundMoney(10)).toBe(10);
  });

  it('não-finito vira 0, nunca NaN/Infinity em soma ou JSON', () => {
    expect(roundMoney(Number.NaN)).toBe(0);
    expect(roundMoney(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('sanitizeMoneyAmount: só finito positivo, já em centavos', () => {
    expect(sanitizeMoneyAmount(100.005)).toBe(100.01);
    expect(sanitizeMoneyAmount(-50)).toBe(0);
    expect(sanitizeMoneyAmount(Number.NaN)).toBe(0);
    expect(sanitizeMoneyAmount(0)).toBe(0);
  });
});

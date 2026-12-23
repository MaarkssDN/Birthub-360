import { describe, expect, it } from 'vitest';
import {
  isValidDocumentDigits,
  jaroWinklerSimilarity,
  normalizePhoneToE164,
} from '../dedup.service.js';

describe('FIX-DEDUP-51 primitivas exportadas sem variante de cópia', () => {
  it('DDI padrão em variante casa a mesma chave E.164', () => {
    expect(normalizePhoneToE164('(11) 98765-4321', '５５')).toBe('+5511987654321');
    expect(normalizePhoneToE164('(11) 98765-4321', ' +55 ')).toBe('+5511987654321');
    expect(normalizePhoneToE164('(415) 555-0132', '１')).toBe('+14155550132');
  });

  it('DDI só-invisível/inválido cai no padrão documentado, sem chave fantasma', () => {
    expect(normalizePhoneToE164('(11) 98765-4321', '\u200B\uFEFF')).toBe('+5511987654321');
    expect(normalizePhoneToE164('(11) 98765-4321', 'abc')).toBe('+5511987654321');
  });

  it('documento em variante confere o DV; inválido segue inválido', () => {
    expect(isValidDocumentDigits('５２９９８２２４７２５')).toBe(true);
    expect(isValidDocumentDigits('529.982.247-25')).toBe(true);
    expect(isValidDocumentDigits('529\u200B98224725')).toBe(true);
    expect(isValidDocumentDigits('５２９９８２２４７２４')).toBe(false);
    expect(isValidDocumentDigits('11111111111')).toBe(false);
    expect(isValidDocumentDigits('5299822472a')).toBe(false);
  });

  it('Jaro-Winkler em variante casa a forma limpa', () => {
    expect(jaroWinklerSimilarity('ｍａｒｉａ　ｓｉｌｖａ', 'maria silva')).toBe(1);
    expect(jaroWinklerSimilarity('maria\u200B silva', 'maria silva')).toBe(1);
    expect(jaroWinklerSimilarity('\u200B', 'maria')).toBe(0);
    expect(jaroWinklerSimilarity('zzz', 'aaa')).toBeLessThan(0.5);
  });
});

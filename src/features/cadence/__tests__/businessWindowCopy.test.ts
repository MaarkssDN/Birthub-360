import { describe, expect, it } from 'vitest';
import {
  isValidIanaTimeZone,
  isWithinCadenceBusinessWindow,
  resolveBusinessTimeZone,
  timeZoneForBrazilianState,
} from '../domain/businessWindow.js';

/**
 * FIX-CADENCIAS-50 — fuso/UF copiados (fullwidth/zero-width) não derrubam a janela
 * comercial do destinatário para o fallback America/Sao_Paulo. Lead de Manaus com
 * `timezone`/`state` colados em variante era avaliado como SP: às 08:00 de Manaus
 * (09:00 em SP) a cadência despachava fora da janela local.
 */

// 2026-08-03 é SEGUNDA. 12:00Z = 09:00 em SP / 08:00 em Manaus.
const SEG_0900_SP_0800_MANAUS = new Date('2026-08-03T12:00:00Z');

describe('businessWindow copiado (fullwidth/zero-width)', () => {
  it('UF em variante casa o fuso regional; só-invisível segue null', () => {
    expect(timeZoneForBrazilianState('ＡＭ')).toBe('America/Manaus');
    expect(timeZoneForBrazilianState('A\u200bM')).toBe('America/Manaus');
    expect(timeZoneForBrazilianState('\u200b\ufeff')).toBeNull();
  });

  it('timezone explícito em variante é válido e vence a UF/fallback', () => {
    expect(isValidIanaTimeZone('Ａｍｅｒｉｃａ／Ｍａｎａｕｓ')).toBe(true);
    expect(resolveBusinessTimeZone({ explicitTimeZone: 'Ａｍｅｒｉｃａ／Ｍａｎａｕｓ' })).toBe(
      'America/Manaus',
    );
    expect(resolveBusinessTimeZone({ explicitTimeZone: 'America/\u200bManaus' })).toBe(
      'America/Manaus',
    );
    expect(resolveBusinessTimeZone({ state: 'ＡＣ' })).toBe('America/Rio_Branco');
  });

  it('janela avalia no fuso limpo: 08:00 Manaus fora, mesmo copiado', () => {
    expect(
      isWithinCadenceBusinessWindow(SEG_0900_SP_0800_MANAUS, 'Ａｍｅｒｉｃａ／Ｍａｎａｕｓ'),
    ).toBe(false);
    expect(isWithinCadenceBusinessWindow(SEG_0900_SP_0800_MANAUS, 'America/Sao_Paulo')).toBe(true);
  });

  it('só-invisível/inválido em variante não inventa fuso — fallback documentado', () => {
    expect(isValidIanaTimeZone('\u200b\ufeff')).toBe(false);
    expect(resolveBusinessTimeZone({ explicitTimeZone: 'Ｍａｒｓ／Ｏｌｙｍｐｕｓ' })).toBe(
      'America/Sao_Paulo',
    );
  });
});

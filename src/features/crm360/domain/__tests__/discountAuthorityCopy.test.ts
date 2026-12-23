import { describe, expect, it } from 'vitest';
import {
  evaluateDiscountAuthority,
  parseDiscountAuthorityThresholds,
  resolveActorDiscountLimitPercent,
} from '../discountAuthority.js';

describe('FIX-CRM-RECEITA-20 — alçada de desconto sem papel/chave invisível ou fullwidth', () => {
  it('papel copiado em largura total ou com zero-width casa a alçada real', () => {
    // Cópia de PDF/planilha/página ou chamador interno/IA: o papel real não
    // pode cair na menor alçada só pelo artefato de cópia.
    expect(resolveActorDiscountLimitPercent('ＧＥＳＴＯＲ')).toBe(20);
    expect(resolveActorDiscountLimitPercent('ADMIN\u200b')).toBe(Number.POSITIVE_INFINITY);
    expect(
      evaluateDiscountAuthority({
        actorRole: 'ＧＥＳＴＯＲ\ufeff',
        lineItems: [{ quantity: 1, unitPrice: 100, discountPercent: 15 }],
      }).allowed,
    ).toBe(true);
  });

  it('papel só-invisível ou desconhecido segue fail-closed na menor alçada', () => {
    expect(resolveActorDiscountLimitPercent('\u200b\ufeff')).toBe(10);
    expect(resolveActorDiscountLimitPercent('DIRETOR')).toBe(10);
    expect(resolveActorDiscountLimitPercent(undefined)).toBe(10);
  });

  it('chave de threshold copiada não é ignorada em favor do default mais frouxo', () => {
    // Org configurou teto de 5% para closer; se a chave fullwidth for
    // ignorada, o default de 10% libera desconto acima da governança.
    expect(
      parseDiscountAuthorityThresholds({
        ｃｌｏｓｅｒＭａｘＰｅｒｃｅｎｔ: 5,
        'managerMaxPercent\u200b': 15,
      }),
    ).toEqual({ closerMaxPercent: 5, managerMaxPercent: 15 });
  });
});

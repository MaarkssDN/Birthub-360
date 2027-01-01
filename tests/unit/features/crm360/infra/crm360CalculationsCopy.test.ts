/**
 * FIX-CRM-RECEITA-36 — cálculo monetário compartilhado (`crm360Calculations`) com
 * artefato de cópia: quantidade/preço/desconto/imposto textuais em largura total
 * ou com zero-width (planilha/PDF/IA fora da rota) viravam NaN no total do item e
 * nos totais do documento, e só-invisível idem — sem erro explícito.
 */
import { describe, expect, it } from 'vitest';
import {
  calculateItem,
  computeDocumentTotals,
  roundMoney,
} from '../../../../../src/features/crm360/infra/crm360Calculations.js';

describe('crm360Calculations — artefato de cópia', () => {
  it('item com numéricos textuais em variante calcula e normaliza para número', () => {
    const item = calculateItem({
      name: 'Serviço',
      quantity: '２',
      unitPrice: '１.０００,００',
      discountPercent: '１０',
      taxPercent: '５',
    } as never);
    expect(item.quantity).toBe(2);
    expect(item.unitPrice).toBe(1000);
    expect(item.discountPercent).toBe(10);
    expect(item.taxPercent).toBe(5);
    // 2 × 1000,00 × 0,90 × 1,05
    expect(item.total).toBe(1890);
  });

  it('totais do documento com itens textuais em variante não viram NaN', () => {
    const items = [
      calculateItem({
        quantity: '３',
        unitPrice: '１００',
        discountPercent: '０',
        taxPercent: '１０',
      } as never),
      calculateItem({
        quantity: 1,
        unitPrice: '５０,００',
        discountPercent: '２０',
        taxPercent: 0,
      } as never),
    ];
    expect(computeDocumentTotals(items)).toEqual({
      subtotal: 350,
      discount: 10,
      tax: 30,
      total: 370,
    });
  });

  it('só-invisível/inválido falha explícito, nunca total NaN nem default inventado', () => {
    expect(() =>
      calculateItem({
        quantity: '​',
        unitPrice: 100,
        discountPercent: 0,
        taxPercent: 0,
      } as never),
    ).toThrow(/quantity/);
    expect(() =>
      calculateItem({
        quantity: 1,
        unitPrice: 'abc',
        discountPercent: 0,
        taxPercent: 0,
      } as never),
    ).toThrow(/unitPrice/);
    expect(() =>
      calculateItem({
        quantity: 1,
        unitPrice: 100,
        discountPercent: Number.NaN,
        taxPercent: 0,
      }),
    ).toThrow(/discountPercent/);
  });

  it('roundMoney textual em variante arredonda; só-invisível falha explícito', () => {
    expect(roundMoney('１２３,４５６' as never)).toBe(123.46);
    expect(() => roundMoney('​' as never)).toThrow(/value/);
  });
});

import { describe, expect, it } from 'vitest';
import {
  calculateItem,
  computeDocumentTotals,
} from '../../../../../src/features/crm360/infra/crm360Calculations.js';

describe('computeDocumentTotals limites', () => {
  it('extremo vira erro 400, não Infinity/500', () => {
    expect(() =>
      computeDocumentTotals([
        { quantity: 1e308, unitPrice: 1e308, discountPercent: 0, taxPercent: 0 },
      ]),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });
  it('calculateItem extremo vira 400', () => {
    expect(() =>
      calculateItem({ quantity: 1e308, unitPrice: 10, discountPercent: 0, taxPercent: 0 }),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });
  it('normal calcula', () => {
    expect(
      computeDocumentTotals([{ quantity: 2, unitPrice: 50, discountPercent: 10, taxPercent: 0 }]),
    ).toEqual({ subtotal: 100, discount: 10, tax: 0, total: 90 });
  });
});

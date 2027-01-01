import { describe, expect, it } from 'vitest';
import { crmDealItemSchema } from '../../../../src/features/crm360/crm360.schema';

// Semântica vigente a preservar: ausente != vazio literal != só-invisível.
describe('sku — ausente/vazio/invisível', () => {
  const base = { name: 'Plano', unitPrice: 10 };
  it('ausente segue undefined', () => {
    expect(crmDealItemSchema.parse(base).sku).toBeUndefined();
  });
  it('vazio literal segue "" (não converter para null)', () => {
    expect(crmDealItemSchema.parse({ ...base, sku: '' }).sku).toBe('');
  });
  it('só-invisível vira null', () => {
    expect(crmDealItemSchema.parse({ ...base, sku: '\u200b\ufeff' }).sku).toBeNull();
  });
  it('null segue null e espaços viram null', () => {
    expect(crmDealItemSchema.parse({ ...base, sku: null }).sku).toBeNull();
    expect(crmDealItemSchema.parse({ ...base, sku: '  ' }).sku).toBeNull();
  });
});

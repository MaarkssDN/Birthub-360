import { describe, expect, it } from 'vitest';
import { propostaFormSchema } from './PropostaForm.js';

const base = {
  type: 'Proposta' as const,
  title: 'Proposta teste',
  currency: 'BRL',
  discount: 0,
  lineItems: [{ name: 'Item', quantity: 1, unitPrice: 100, discountPercent: 0, taxPercent: 0 }],
};

describe('PropostaForm datas validUntil/dueDate (id4280)', () => {
  it('aceita datas vazias e vencimento igual/posterior ao fim da validade', () => {
    expect(propostaFormSchema.safeParse({ ...base, validUntil: '', dueDate: '' }).success).toBe(
      true,
    );
    expect(
      propostaFormSchema.safeParse({ ...base, validUntil: '2026-12-31', dueDate: '2026-12-31' })
        .success,
    ).toBe(true);
    expect(
      propostaFormSchema.safeParse({ ...base, validUntil: '2026-12-31', dueDate: '2027-01-15' })
        .success,
    ).toBe(true);
    expect(propostaFormSchema.safeParse({ ...base, dueDate: '2027-01-15' }).success).toBe(true);
  });

  it('rejeita vencimento anterior ao fim da validade, com erro em dueDate', () => {
    const result = propostaFormSchema.safeParse({
      ...base,
      validUntil: '2026-12-31',
      dueDate: '2026-12-30',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'dueDate')).toBe(true);
    }
  });

  it('rejeita data inexistente no calendário', () => {
    expect(
      propostaFormSchema.safeParse({ ...base, validUntil: '2026-02-30', dueDate: '' }).success,
    ).toBe(false);
    expect(
      propostaFormSchema.safeParse({ ...base, validUntil: '', dueDate: '31/12/2026' }).success,
    ).toBe(false);
  });
});

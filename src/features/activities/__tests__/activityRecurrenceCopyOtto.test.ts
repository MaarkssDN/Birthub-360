import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';

/**
 * FIX-AGENDA-60: interval/count de recorrência vindos de cópia/IA em
 * variante (fullwidth/invisível) eram rejeitados — frequency já limpava
 * (FIX-AGENDA-35/44), mas os números seguiam `z.number()` cru no schema
 * e `Number.isInteger` cru no domínio.
 */
describe('recorrência com interval/count em variante de cópia', () => {
  it('schema aceita interval/count textuais fullwidth/invisível', () => {
    const parsed = activitySchema.parse({
      type: 'Ligação',
      owner: 'Maria',
      date: '2026-12-21',
      leadId: 'lead-1',
      recurrence: { frequency: 'ｗｅｅｋｌｙ', interval: '２', count: '３\u200b' },
    });
    expect(parsed.recurrence).toEqual({ frequency: 'weekly', interval: 2, count: 3 });
  });

  it('schema mantém default do interval e rejeita só-invisível/fora do teto', () => {
    const base = { type: 'Ligação', owner: 'Maria', date: '2026-12-21', leadId: 'lead-1' };
    expect(
      activitySchema.parse({ ...base, recurrence: { frequency: 'daily', count: '２' } }).recurrence,
    ).toEqual({ frequency: 'daily', interval: 1, count: 2 });
    expect(() =>
      activitySchema.parse({
        ...base,
        recurrence: { frequency: 'daily', interval: '\u200b', count: 3 },
      }),
    ).toThrow();
    expect(() =>
      activitySchema.parse({
        ...base,
        recurrence: { frequency: 'daily', interval: 1, count: '５３' },
      }),
    ).toThrow();
    expect(() =>
      activitySchema.parse({
        ...base,
        recurrence: { frequency: 'daily', interval: '１,５', count: 3 },
      }),
    ).toThrow();
  });

  it('domínio direto (IA fora da rota) expande com números textuais em variante', () => {
    expect(
      expandRecurrenceDates('2026-12-21', {
        frequency: 'weekly',
        interval: '２',
        count: '３',
      }),
    ).toEqual(['2026-12-21', '2027-01-04', '2027-01-18']);
  });

  it('domínio rejeita só-invisível e textual fora do teto sem expandir', () => {
    expect(() =>
      expandRecurrenceDates('2026-12-21', {
        frequency: 'weekly',
        interval: '\u200b',
        count: 3,
      }),
    ).toThrow(/Intervalo/);
    expect(() =>
      expandRecurrenceDates('2026-12-21', {
        frequency: 'weekly',
        interval: 1,
        count: '５３',
      }),
    ).toThrow(/52/);
  });
});

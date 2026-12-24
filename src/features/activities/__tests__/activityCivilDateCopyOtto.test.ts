import { describe, expect, it } from 'vitest';
import {
  civilDayRangeUtc,
  parseActivityDate,
  wallTimeInZoneToUtcIso,
} from '../domain/activityDate.js';
import { localDateOnlyToIso } from '../domain/activityFormDate.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';

/**
 * FIX-AGENDA-40: data civil/horário vindos de cópia (PDF/planilha/página)
 * em largura total ou com caractere invisível são o valor real, mas os
 * parsers de data civil só faziam trim() — criação/recorrência rejeitavam
 * com 400 falso e o filtro de dia caía no fallback (null).
 */
describe('FIX-AGENDA-40 — data civil de cópia invisível/fullwidth', () => {
  it('wallTimeInZoneToUtcIso aceita data e horário fullwidth/invisível', () => {
    expect(wallTimeInZoneToUtcIso('２０２６-１２-１９', '１４:３０')).toBe(
      '2026-12-19T17:30:00.000Z',
    );
    expect(wallTimeInZoneToUtcIso('2026-12-19\u200b', '14:30\ufeff')).toBe(
      '2026-12-19T17:30:00.000Z',
    );
    // Horário só-invisível vale como ausente (meia-noite civil), não 400.
    expect(wallTimeInZoneToUtcIso('2026-12-19', '\u200b\ufeff')).toBe('2026-12-19T03:00:00.000Z');
  });

  it('parseActivityDate e civilDayRangeUtc reconhecem date-only de cópia', () => {
    expect(parseActivityDate('２０２６-１２-１９').toISOString()).toBe('2026-12-19T03:00:00.000Z');
    expect(parseActivityDate('2026-12-19\u200b').toISOString()).toBe('2026-12-19T03:00:00.000Z');
    const range = civilDayRangeUtc('２０２６-１２-１９');
    expect(range?.gte.toISOString()).toBe('2026-12-19T03:00:00.000Z');
    expect(range?.lt.toISOString()).toBe('2026-12-20T03:00:00.000Z');
  });

  it('recorrência e formulário expandem a partir da data de cópia; inválido real segue rejeitado', () => {
    expect(
      expandRecurrenceDates('２０２６-１２-１９', {
        frequency: 'weekly',
        interval: 1,
        count: 2,
      }),
    ).toEqual(['2026-12-19', '2026-12-26']);
    const iso = localDateOnlyToIso('2026-12-19\u200b');
    expect(new Date(iso).getDate()).toBe(19);
    expect(() => parseActivityDate('\u200b\ufeff')).toThrow();
    expect(() => wallTimeInZoneToUtcIso('２０２６-０２-３０', null)).toThrow();
    expect(civilDayRangeUtc('\u200b\ufeff')).toBeNull();
  });
});

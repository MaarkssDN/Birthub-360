import { describe, expect, it } from 'vitest';
import {
  brazilEndOfDayUtc,
  brazilMonthKey,
  brazilMonthRange,
  shiftBrazilMonth,
} from '../../../../src/shared/time/brazilCalendar.js';

describe('brazilCalendar', () => {
  it('mantém 23:30 de Brasília no mês brasileiro, mesmo já sendo o mês seguinte em UTC', () => {
    expect(brazilMonthKey(new Date('2026-09-01T02:30:00.000Z'))).toBe('2026-08');
  });

  it('cria fronteiras mensais em 00:00 BRT, não 00:00 UTC', () => {
    const range = brazilMonthRange('2026-08');
    expect(range.start.toISOString()).toBe('2026-08-01T03:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-09-01T03:00:00.000Z');
    expect(range.daysInMonth).toBe(31);
  });

  it('atravessa ano e preserva fim inclusivo de dia em Brasília', () => {
    expect(shiftBrazilMonth('2026-01', -1)).toBe('2025-12');
    expect(brazilEndOfDayUtc(2026, 7, 20).toISOString()).toBe('2026-08-21T02:59:59.999Z');
  });

  it('shiftBrazilMonth mantém chave YYYY-MM com 4 dígitos e ano exato em anos antigos (Schemathesis #567)', () => {
    // Antes: '0300-01' -4 → '299-09' (sem zero à esquerda), que o próprio brazilMonthRange recusava (500).
    expect(shiftBrazilMonth('0300-01', -4)).toBe('0299-09');
    expect(() => brazilMonthRange(shiftBrazilMonth('0300-01', -4))).not.toThrow();
    // Date.UTC(ano 0–99) mapeava para 1900–1999.
    expect(shiftBrazilMonth('0050-01', 0)).toBe('0050-01');
    expect(shiftBrazilMonth('0050-01', 13)).toBe('0051-02');
  });
});

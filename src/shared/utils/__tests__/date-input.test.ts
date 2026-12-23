import { describe, expect, it } from 'vitest';
import {
  clampMonthInputValue,
  isValidDateInputValue,
  isValidDateRange,
  isValidDateTimeRange,
  isValidMonthInputValue,
  toLocalDateInputValue,
  toLocalDateTimeInputValue,
  toLocalMonthInputValue,
} from '../date-input.js';

describe('date-input (fuso local, sem armadilha UTC)', () => {
  it('toLocalDateInputValue usa o dia local, não o dia UTC', () => {
    // 23h30 local: em fusos negativos o ISO UTC já é o dia seguinte.
    const d = new Date(2026, 11, 20, 23, 30);
    expect(toLocalDateInputValue(d)).toBe('2026-12-20');
  });

  it('toLocalDateTimeInputValue formata YYYY-MM-DDTHH:mm local com zero à esquerda', () => {
    expect(toLocalDateTimeInputValue(new Date(2026, 0, 5, 9, 7))).toBe('2026-01-05T09:07');
  });

  it('isValidDateRange aceita fim vazio (aberto) e fim igual ao início', () => {
    expect(isValidDateRange('2026-12-20', '')).toBe(true);
    expect(isValidDateRange('2026-12-20', '2026-12-20')).toBe(true);
    expect(isValidDateRange('2026-12-20', '2026-12-21')).toBe(true);
  });

  it('isValidDateRange rejeita fim antes do início', () => {
    expect(isValidDateRange('2026-12-21', '2026-12-20')).toBe(false);
  });

  it('isValidDateInputValue exige data real de calendário', () => {
    expect(isValidDateInputValue('2026-12-31')).toBe(true);
    expect(isValidDateInputValue('2028-02-29')).toBe(true);
    expect(isValidDateInputValue('2026-02-29')).toBe(false);
    expect(isValidDateInputValue('2026-02-30')).toBe(false);
    expect(isValidDateInputValue('31/12/2026')).toBe(false);
    expect(isValidDateInputValue('')).toBe(false);
  });

  it('toLocalMonthInputValue formata YYYY-MM local com zero à esquerda', () => {
    expect(toLocalMonthInputValue(new Date(2026, 0, 31, 23, 30))).toBe('2026-01');
    expect(toLocalMonthInputValue(new Date(2026, 11, 1))).toBe('2026-12');
  });

  it('isValidMonthInputValue exige mês 01-12 no formato YYYY-MM', () => {
    expect(isValidMonthInputValue('2026-01')).toBe(true);
    expect(isValidMonthInputValue('2026-12')).toBe(true);
    expect(isValidMonthInputValue('2026-00')).toBe(false);
    expect(isValidMonthInputValue('2026-13')).toBe(false);
    expect(isValidMonthInputValue('2026-1')).toBe(false);
    expect(isValidMonthInputValue('')).toBe(false);
  });

  it('clampMonthInputValue volta ao mês máximo quando futuro, vazio ou inválido', () => {
    expect(clampMonthInputValue('2026-11', '2026-12')).toBe('2026-11');
    expect(clampMonthInputValue('2026-12', '2026-12')).toBe('2026-12');
    expect(clampMonthInputValue('2027-01', '2026-12')).toBe('2026-12');
    expect(clampMonthInputValue('', '2026-12')).toBe('2026-12');
    expect(clampMonthInputValue('2026-13', '2026-12')).toBe('2026-12');
  });

  it('isValidDateTimeRange exige fim estritamente depois do início', () => {
    expect(isValidDateTimeRange('2026-12-21T10:00', '2026-12-21T11:00')).toBe(true);
    expect(isValidDateTimeRange('2026-12-21T10:00', '2026-12-21T10:00')).toBe(false);
    expect(isValidDateTimeRange('2026-12-21T11:00', '2026-12-21T10:00')).toBe(false);
    expect(isValidDateTimeRange('', '2026-12-21T10:00')).toBe(true);
    expect(isValidDateTimeRange('invalido', '2026-12-21T10:00')).toBe(false);
  });
});

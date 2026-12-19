import { describe, expect, it } from 'vitest';
import {
  bookingWallTimeToUtc,
  computeAvailableSlots,
  computeBookingReminderPlan,
  validateBookingSlot,
} from '../../../../src/features/calendar/booking-availability';

// 2026-12-14 é segunda-feira; 2026-12-19 é sábado.
const MONDAY = '2026-12-14';
const SATURDAY = '2026-12-19';
const NOW = new Date('2026-12-13T12:00:00Z'); // domingo 09:00 em São Paulo

describe('booking-availability (Fatia 1)', () => {
  it('converte hora de parede America/Sao_Paulo para UTC (-03:00)', () => {
    expect(bookingWallTimeToUtc(MONDAY, '10:00').toISOString()).toBe('2026-12-14T13:00:00.000Z');
  });

  it('oferece só janelas seg–sex 09–12/14–18, sem almoço', () => {
    const slots = computeAvailableSlots({ date: MONDAY, durationMin: 30, busy: [], now: NOW });
    expect(slots).toContain('09:00');
    expect(slots).toContain('11:30');
    expect(slots).not.toContain('12:00');
    expect(slots).toContain('14:00');
    expect(slots).toContain('17:30');
    expect(slots).not.toContain('18:00');
  });

  it('fim de semana indisponível', () => {
    expect(computeAvailableSlots({ date: SATURDAY, durationMin: 30, busy: [], now: NOW })).toEqual([]);
    expect(
      validateBookingSlot({ date: SATURDAY, time: '10:00', durationMin: 30, busy: [], now: NOW }),
    ).toBe('weekend');
  });

  it('buffer de 15min após reunião bloqueia o slot seguinte da grade', () => {
    const busy = [
      { start: bookingWallTimeToUtc(MONDAY, '09:00'), end: bookingWallTimeToUtc(MONDAY, '09:30') },
    ];
    const slots = computeAvailableSlots({ date: MONDAY, durationMin: 30, busy, now: NOW });
    expect(slots).not.toContain('09:00');
    expect(slots).not.toContain('09:30'); // buffer até 09:45
    expect(slots).toContain('10:00');
  });

  it('conflito por intervalo: reunião de 60min bloqueia o meio dela', () => {
    const busy = [
      { start: bookingWallTimeToUtc(MONDAY, '09:00'), end: bookingWallTimeToUtc(MONDAY, '10:00') },
    ];
    expect(
      validateBookingSlot({ date: MONDAY, time: '09:30', durationMin: 30, busy, now: NOW }),
    ).toBe('conflict');
  });

  it('antecedência mínima de 2h e máxima de 60 dias', () => {
    const soonNow = bookingWallTimeToUtc(MONDAY, '08:30');
    expect(
      validateBookingSlot({ date: MONDAY, time: '10:00', durationMin: 30, busy: [], now: soonNow }),
    ).toBe('too_soon');
    expect(
      validateBookingSlot({ date: '2027-03-01', time: '10:00', durationMin: 30, busy: [], now: NOW }),
    ).toBe('too_far');
  });

  it('fora da janela e data inválida são recusados', () => {
    expect(
      validateBookingSlot({ date: MONDAY, time: '12:30', durationMin: 30, busy: [], now: NOW }),
    ).toBe('outside_window');
    expect(
      validateBookingSlot({ date: '2026-02-30', time: '10:00', durationMin: 30, busy: [], now: NOW }),
    ).toBe('invalid_date');
  });

  it('duração maior reduz os inícios que cabem na janela', () => {
    const slots = computeAvailableSlots({ date: MONDAY, durationMin: 60, busy: [], now: NOW });
    expect(slots).toContain('11:00');
    expect(slots).not.toContain('11:30');
    expect(slots).toContain('17:00');
  });

  it('plano de lembretes e-mail 24h+1h, recalculável e sem vencidos', () => {
    const start = bookingWallTimeToUtc(MONDAY, '10:00');
    expect(computeBookingReminderPlan(start, NOW)).toEqual([
      { channel: 'email', offsetHours: 24, sendAt: '2026-12-13T13:00:00.000Z' },
      { channel: 'email', offsetHours: 1, sendAt: '2026-12-14T12:00:00.000Z' },
    ]);
    const lateNow = new Date('2026-12-14T11:30:00Z');
    expect(computeBookingReminderPlan(start, lateNow)).toEqual([
      { channel: 'email', offsetHours: 1, sendAt: '2026-12-14T12:00:00.000Z' },
    ]);
  });
});

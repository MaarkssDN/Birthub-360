import { describe, expect, it } from 'vitest';
import {
  bookingAfternoonFirstGridTime,
  bookingAfternoonGridBounds,
  bookingAfternoonGridBoundsLabel,
  bookingAfternoonFractionOfDay,
  bookingAfternoonGridCount,
  bookingAfternoonLastGridTime,
  bookingAfternoonGridCountPerWeek,
  bookingAfternoonPercentOfDay,
  bookingAfternoonMinusMorningMinutes,
  bookingAfternoonWindowHours,
  bookingAfternoonWindowMinutes,
  bookingBusinessDaysBetween,
  bookingBusinessWeekdays,
  bookingBusinessWeekdaysLabel,
  bookingMaxLeadLabel,
  bookingMorningFirstGridTime,
  bookingMorningGridBounds,
  bookingMorningGridBoundsLabel,
  bookingMorningFractionOfDay,
  bookingMorningGridCount,
  bookingMorningLastGridTime,
  bookingMorningGridCountPerWeek,
  bookingMorningPercentOfDay,
  bookingMorningWindowHours,
  bookingMorningWindowMinutes,
  bookingMaxMeetingsPerDay,
  bookingMaxMeetingsPerDaySummaryLabel,
  bookingMaxMeetingsPerWeek,
  bookingMaxMeetingsPerWeekSummaryLabel,
  bookingOccupancyPerDay,
  bookingOccupancyPerDaySummaryLabel,
  bookingOccupancyPercentPerDay,
  bookingOccupancyPerWeekSummaryLabel,
  bookingOccupancyPercentPerWeek,
  bookingOccupancyPerWeek,
  bookingMeetingFractionOfBusy,
  bookingMeetingHoursPerDay,
  bookingMeetingHoursPerWeek,
  bookingMeetingMinutesPerDay,
  bookingMeetingPercentOfBusy,
  bookingMeetingMinutesPerWeek,
  bookingBufferFractionOfBusy,
  bookingBufferHoursPerDay,
  bookingBufferHoursPerWeek,
  bookingBufferLabel,
  bookingCapacityPerDaySummaryLabel,
  bookingCapacityPerWeekSummaryLabel,
  bookingCapacitySummaryLabel,
  bookingBufferMinutes,
  bookingBufferPercent,
  bookingBufferPercentOfBusy,
  bookingBufferRatio,
  bookingBufferMinutesPerDay,
  bookingBufferMinutesPerWeek,
  bookingBusyBlockHours,
  bookingBusyBlockMinutes,
  bookingBusyHoursPerDay,
  bookingBusyHoursPerWeek,
  bookingBusyMinutesPerDay,
  bookingBusyMinutesPerMeeting,
  bookingBusyMinutesPerWeek,
  bookingFreeFractionPerDay,
  bookingFreeFractionPerWeek,
  bookingFreeHoursPerDay,
  bookingFreeHoursPerWeek,
  bookingFreeMinutesPerDay,
  bookingFreeMinutesPerMeeting,
  bookingFreeMinutesPerWeek,
  bookingFreePerDaySummaryLabel,
  bookingFreePercentPerDay,
  bookingFreePercentPerWeek,
  bookingConfigSummary,
  bookingDayCloseLabel,
  bookingDayOpenLabel,
  bookingDaySpanLabel,
  bookingDaySpanMinutes,
  bookingTimezone,
  bookingBusyEnd,
  bookingGridBounds,
  bookingGridBoundsByWindow,
  bookingGridBoundsLabels,
  bookingGridBoundsLabelsJoined,
  bookingGridCount,
  bookingGridSummaryLabel,
  bookingGridCountPerWeek,
  bookingGridCountPerWeekSummaryLabel,
  bookingGridCountSummaryLabel,
  bookingGridTimes,
  bookingLeadBounds,
  bookingMinLeadLabel,
  bookingLunchBreakLabel,
  bookingLunchBreakMinutes,
  bookingReminderOffsetsHours,
  bookingReminderOffsetsLabel,
  bookingScheduleBufferLabel,
  bookingScheduleFullLabel,
  bookingScheduleLeadLabel,
  bookingScheduleReminderLabel,
  bookingScheduleSummaryLabel,
  bookingScheduleTimezoneLabel,
  bookingGridTimesByWindow,
  bookingSlotEnd,
  bookingSlotStepLabel,
  bookingSlotStepMinutes,
  bookingWallTimeToUtc,
  bookingWindowHoursPerDay,
  bookingWindowHoursPerDayLabel,
  bookingWindowHoursPerWeek,
  bookingWindowHoursPerWeekLabel,
  bookingWindowCountPerDay,
  bookingWindowCountPerWeek,
  bookingWindowLabels,
  bookingWindowLabelsJoined,
  bookingWindowMinutesPerDay,
  bookingWindowMinutesPerDayLabel,
  bookingWindowMinutesPerWeek,
  bookingWindowMinutesPerWeekLabel,
  computeAvailableSlots,
  computeBookingReminderPlan,
  diffBookingReminderPlan,
  isBookingBusinessDay,
  isBookingGridTime,
  isBookingTimeInWindow,
  isBookingWeekend,
  mergeBusyIntervals,
  nextBookingBusinessDay,
  nextBookingGridTime,
  previousBookingGridTime,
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

describe('mergeBusyIntervals (interno + externo)', () => {
  it('funde sobrepostos/adjacentes, ordena e descarta inválidos', () => {
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 8, 10, h, m));
    const merged = mergeBusyIntervals(
      [
        { start: at(14), end: at(15) },
        { start: at(9), end: at(10) },
      ],
      [
        { start: at(9, 30), end: at(10, 30) },
        { start: at(15), end: at(16) },
        { start: at(18), end: at(18) },
      ],
    );
    expect(merged).toEqual([
      { start: at(9), end: at(10, 30) },
      { start: at(14), end: at(16) },
    ]);
  });

  it('fontes vazias devolvem lista vazia', () => {
    expect(mergeBusyIntervals([], [])).toEqual([]);
  });
});


describe('diffBookingReminderPlan (lembretes recalculados)', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const oldStart = new Date('2026-12-15T14:00:00Z');

  it('reagendar cancela o plano antigo e cria o novo', () => {
    const diff = diffBookingReminderPlan(oldStart, new Date('2026-12-16T14:00:00Z'), now);
    expect(diff.cancel.map((i) => i.offsetHours)).toEqual([24, 1]);
    expect(diff.create.map((i) => i.sendAt)).toEqual([
      '2026-12-15T14:00:00.000Z',
      '2026-12-16T13:00:00.000Z',
    ]);
  });

  it('cancelar (newStart null) cancela tudo e não cria nada', () => {
    const diff = diffBookingReminderPlan(oldStart, null, now);
    expect(diff.cancel).toHaveLength(2);
    expect(diff.create).toEqual([]);
  });

  it('mesmo início não gera diff', () => {
    expect(diffBookingReminderPlan(oldStart, oldStart, now)).toEqual({ cancel: [], create: [] });
  });
});

describe('bookingSlotEnd', () => {
  it('soma a duração e rejeita duração inválida', () => {
    const start = new Date('2026-12-14T12:00:00.000Z');
    expect(bookingSlotEnd(start, 30)?.toISOString()).toBe('2026-12-14T12:30:00.000Z');
    expect(bookingSlotEnd(start, 0)).toBeNull();
    expect(bookingSlotEnd(start, Number.NaN)).toBeNull();
  });
});

describe('bookingBusyEnd', () => {
  it('inclui buffer de 15min por default', () => {
    const start = new Date('2026-12-14T12:00:00.000Z');
    expect(bookingBusyEnd(start, 30)?.toISOString()).toBe('2026-12-14T12:45:00.000Z');
    expect(bookingBusyEnd(start, 30, -1)).toBeNull();
  });
});

describe('isBookingBusinessDay', () => {
  it('seg–sex true, fim de semana e inválida false', () => {
    expect(isBookingBusinessDay(MONDAY)).toBe(true);
    expect(isBookingBusinessDay(SATURDAY)).toBe(false);
    expect(isBookingBusinessDay('2026-02-30')).toBe(false);
  });
});

describe('nextBookingBusinessDay', () => {
  it('pula fim de semana', () => {
    expect(nextBookingBusinessDay('2026-12-18')).toBe('2026-12-21');
    expect(nextBookingBusinessDay(MONDAY)).toBe('2026-12-15');
    expect(nextBookingBusinessDay('x')).toBeNull();
  });
});

describe('bookingBusinessDaysBetween', () => {
  it('lista seg–sex no intervalo', () => {
    expect(bookingBusinessDaysBetween('2026-12-18', '2026-12-22')).toEqual([
      '2026-12-18',
      '2026-12-21',
      '2026-12-22',
    ]);
    expect(bookingBusinessDaysBetween('2026-12-22', '2026-12-18')).toEqual([]);
  });
});

describe('bookingWindowMinutesPerDay', () => {
  it('09–12 + 14–18 = 420 minutos', () => {
    expect(bookingWindowMinutesPerDay()).toBe(420);
  });
});

describe('bookingMaxMeetingsPerDay', () => {
  it('420/(30+15)=9; inválida=0', () => {
    expect(bookingMaxMeetingsPerDay(30)).toBe(9);
    expect(bookingMaxMeetingsPerDay(0)).toBe(0);
  });
});

describe('isBookingTimeInWindow', () => {
  it('janelas 09–12/14–18', () => {
    expect(isBookingTimeInWindow('09:00')).toBe(true);
    expect(isBookingTimeInWindow('12:00')).toBe(false);
    expect(isBookingTimeInWindow('17:59')).toBe(true);
    expect(isBookingTimeInWindow('x')).toBe(false);
  });
});

describe('bookingGridTimes', () => {
  it('grade 30min sem almoço', () => {
    const times = bookingGridTimes(30);
    expect(times[0]).toBe('09:00');
    expect(times).toContain('11:30');
    expect(times).not.toContain('12:00');
    expect(times.at(-1)).toBe('17:30');
    expect(bookingGridTimes(0)).toEqual([]);
  });
});

describe('isBookingGridTime', () => {
  it('alinhamento à grade', () => {
    expect(isBookingGridTime('09:30', 30)).toBe(true);
    expect(isBookingGridTime('09:15', 30)).toBe(false);
    expect(isBookingGridTime('12:00', 30)).toBe(false);
  });
});

describe('nextBookingGridTime', () => {
  it('avança na grade e pula almoço', () => {
    expect(nextBookingGridTime('09:00', 30)).toBe('09:30');
    expect(nextBookingGridTime('11:30', 30)).toBe('14:00');
    expect(nextBookingGridTime('17:30', 30)).toBeNull();
  });
});

describe('previousBookingGridTime', () => {
  it('volta na grade e pula almoço', () => {
    expect(previousBookingGridTime('09:30', 30)).toBe('09:00');
    expect(previousBookingGridTime('14:00', 30)).toBe('11:30');
    expect(previousBookingGridTime('09:00', 30)).toBeNull();
  });
});

describe('bookingGridCount', () => {
  it('30min: 6 manhã + 8 tarde = 14', () => {
    expect(bookingGridCount(30)).toBe(14);
    expect(bookingGridCount(0)).toBe(0);
  });
});

describe('bookingGridBounds', () => {
  it('primeiro/último da grade', () => {
    expect(bookingGridBounds(30)).toEqual({ first: '09:00', last: '17:30' });
    expect(bookingGridBounds(0)).toBeNull();
  });
});

describe('bookingGridTimesByWindow', () => {
  it('manhã 6, tarde 8', () => {
    const [morning, afternoon] = bookingGridTimesByWindow(30);
    expect(morning).toHaveLength(6);
    expect(afternoon).toHaveLength(8);
  });
});

describe('bookingWindowLabels', () => {
  it('rótulos das janelas', () => {
    expect(bookingWindowLabels()).toEqual(['09:00–12:00', '14:00–18:00']);
  });
});

describe('bookingLeadBounds', () => {
  it('2h a 60 dias', () => {
    expect(bookingLeadBounds()).toEqual({ minHours: 2, maxDays: 60 });
  });
});

describe('bookingBufferMinutes', () => {
  it('15 minutos', () => {
    expect(bookingBufferMinutes()).toBe(15);
  });
});

describe('bookingTimezone', () => {
  it('America/Sao_Paulo', () => {
    expect(bookingTimezone()).toBe('America/Sao_Paulo');
  });
});

describe('bookingReminderOffsetsHours', () => {
  it('24h e 1h', () => {
    expect(bookingReminderOffsetsHours()).toEqual([24, 1]);
  });
});

describe('bookingSlotStepMinutes', () => {
  it('30 minutos', () => {
    expect(bookingSlotStepMinutes()).toBe(30);
  });
});

describe('bookingBusinessWeekdays', () => {
  it('seg a sex', () => {
    expect(bookingBusinessWeekdays()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('bookingConfigSummary', () => {
  it('resumo deliberado', () => {
    expect(bookingConfigSummary()).toEqual({
      timezone: 'America/Sao_Paulo',
      windows: ['09:00–12:00', '14:00–18:00'],
      bufferMin: 15,
      lead: { minHours: 2, maxDays: 60 },
      reminderOffsetsHours: [24, 1],
    });
  });
});

describe('isBookingWeekend', () => {
  it('sábado sim, segunda não', () => {
    expect(isBookingWeekend(SATURDAY)).toBe(true);
    expect(isBookingWeekend(MONDAY)).toBe(false);
  });
});

describe('bookingLunchBreakLabel', () => {
  it('12:00–14:00', () => {
    expect(bookingLunchBreakLabel()).toBe('12:00–14:00');
  });
});

describe('bookingLunchBreakMinutes', () => {
  it('120 minutos', () => {
    expect(bookingLunchBreakMinutes()).toBe(120);
  });
});

describe('bookingDayOpenLabel', () => {
  it('09:00', () => {
    expect(bookingDayOpenLabel()).toBe('09:00');
  });
});

describe('bookingDayCloseLabel', () => {
  it('18:00', () => {
    expect(bookingDayCloseLabel()).toBe('18:00');
  });
});

describe('bookingDaySpanLabel', () => {
  it('09:00–18:00', () => {
    expect(bookingDaySpanLabel()).toBe('09:00–18:00');
  });
});

describe('bookingDaySpanMinutes', () => {
  it('540', () => {
    expect(bookingDaySpanMinutes()).toBe(540);
  });
});

describe('bookingWindowHoursPerDay', () => {
  it('7', () => {
    expect(bookingWindowHoursPerDay()).toBe(7);
  });
});

describe('bookingWindowMinutesPerWeek', () => {
  it('2100', () => {
    expect(bookingWindowMinutesPerWeek()).toBe(2100);
  });
});

describe('bookingWindowHoursPerWeek', () => {
  it('35', () => {
    expect(bookingWindowHoursPerWeek()).toBe(35);
  });
});

describe('bookingMaxMeetingsPerWeek', () => {
  it('30min -> 45; inválida -> 0', () => {
    expect(bookingMaxMeetingsPerWeek(30)).toBe(45);
    expect(bookingMaxMeetingsPerWeek(0)).toBe(0);
  });
});

describe('bookingGridCountPerWeek', () => {
  it('30min -> 70; inválida -> 0', () => {
    expect(bookingGridCountPerWeek(30)).toBe(70);
    expect(bookingGridCountPerWeek(0)).toBe(0);
  });
});

describe('bookingBufferMinutesPerWeek', () => {
  it('30min -> 675; inválida -> 0', () => {
    expect(bookingBufferMinutesPerWeek(30)).toBe(675);
    expect(bookingBufferMinutesPerWeek(0)).toBe(0);
  });
});

describe('bookingMeetingMinutesPerWeek', () => {
  it('30min -> 1350; inválida -> 0', () => {
    expect(bookingMeetingMinutesPerWeek(30)).toBe(1350);
    expect(bookingMeetingMinutesPerWeek(0)).toBe(0);
  });
});

describe('bookingBusyMinutesPerWeek', () => {
  it('30min -> 2025; inválida -> 0', () => {
    expect(bookingBusyMinutesPerWeek(30)).toBe(2025);
    expect(bookingBusyMinutesPerWeek(0)).toBe(0);
  });
});

describe('bookingFreeMinutesPerWeek', () => {
  it('30min -> 75', () => {
    expect(bookingFreeMinutesPerWeek(30)).toBe(75);
  });
});

describe('bookingOccupancyPerWeek', () => {
  it('30min -> 2025/2100', () => {
    expect(bookingOccupancyPerWeek(30)).toBeCloseTo(2025 / 2100);
  });
});

describe('bookingOccupancyPercentPerWeek', () => {
  it('30min -> 96', () => {
    expect(bookingOccupancyPercentPerWeek(30)).toBe(96);
  });
});

describe('bookingFreeMinutesPerDay', () => {
  it('30min -> 15', () => {
    expect(bookingFreeMinutesPerDay(30)).toBe(15);
  });
});

describe('bookingBusyMinutesPerDay', () => {
  it('30min -> 405', () => {
    expect(bookingBusyMinutesPerDay(30)).toBe(405);
  });
});

describe('bookingMeetingMinutesPerDay', () => {
  it('30min -> 270', () => {
    expect(bookingMeetingMinutesPerDay(30)).toBe(270);
  });
});

describe('bookingBufferMinutesPerDay', () => {
  it('30min -> 135', () => {
    expect(bookingBufferMinutesPerDay(30)).toBe(135);
  });
});

describe('bookingOccupancyPerDay', () => {
  it('30min -> 2025/2100', () => {
    expect(bookingOccupancyPerDay(30)).toBeCloseTo(2025 / 2100);
  });
});

describe('bookingOccupancyPercentPerDay', () => {
  it('30min -> 96', () => {
    expect(bookingOccupancyPercentPerDay(30)).toBe(96);
  });
});

describe('bookingFreePercentPerDay', () => {
  it('30min -> 4', () => {
    expect(bookingFreePercentPerDay(30)).toBe(4);
  });
});

describe('bookingFreePercentPerWeek', () => {
  it('30min -> 4', () => {
    expect(bookingFreePercentPerWeek(30)).toBe(4);
  });
});

describe('bookingFreeFractionPerDay', () => {
  it('30min -> 75/2100', () => {
    expect(bookingFreeFractionPerDay(30)).toBeCloseTo(75 / 2100);
  });
});

describe('bookingFreeFractionPerWeek', () => {
  it('30min -> 75/2100', () => {
    expect(bookingFreeFractionPerWeek(30)).toBeCloseTo(75 / 2100);
  });
});

describe('bookingFreeMinutesPerMeeting', () => {
  it('30min -> 15/9', () => {
    expect(bookingFreeMinutesPerMeeting(30)).toBeCloseTo(15 / 9);
  });
});

describe('bookingBusyMinutesPerMeeting', () => {
  it('30min -> 45', () => {
    expect(bookingBusyMinutesPerMeeting(30)).toBe(45);
  });
});

describe('bookingBufferRatio', () => {
  it('30min -> 0.5', () => {
    expect(bookingBufferRatio(30)).toBe(0.5);
  });
});

describe('bookingBufferPercent', () => {
  it('30min -> 50', () => {
    expect(bookingBufferPercent(30)).toBe(50);
  });
});

describe('bookingMeetingFractionOfBusy', () => {
  it('30min -> 30/45', () => {
    expect(bookingMeetingFractionOfBusy(30)).toBeCloseTo(30 / 45);
  });
});

describe('bookingMeetingPercentOfBusy', () => {
  it('30min -> 67', () => {
    expect(bookingMeetingPercentOfBusy(30)).toBe(67);
  });
});

describe('bookingBufferFractionOfBusy', () => {
  it('30min -> 15/45', () => {
    expect(bookingBufferFractionOfBusy(30)).toBeCloseTo(15 / 45);
  });
});

describe('bookingBufferPercentOfBusy', () => {
  it('30min -> 33', () => {
    expect(bookingBufferPercentOfBusy(30)).toBe(33);
  });
});

describe('bookingBusyBlockMinutes', () => {
  it('30min -> 45', () => {
    expect(bookingBusyBlockMinutes(30)).toBe(45);
  });
});

describe('bookingBusyBlockHours', () => {
  it('30min -> 0.75', () => {
    expect(bookingBusyBlockHours(30)).toBe(0.75);
  });
});

describe('bookingMeetingHoursPerDay', () => {
  it('30min -> 4.5', () => {
    expect(bookingMeetingHoursPerDay(30)).toBe(4.5);
  });
});

describe('bookingMeetingHoursPerWeek', () => {
  it('30min -> 22.5', () => {
    expect(bookingMeetingHoursPerWeek(30)).toBe(22.5);
  });
});

describe('bookingBusyHoursPerDay', () => {
  it('30min -> 6.75', () => {
    expect(bookingBusyHoursPerDay(30)).toBe(6.75);
  });
});

describe('bookingBusyHoursPerWeek', () => {
  it('30min -> 33.75', () => {
    expect(bookingBusyHoursPerWeek(30)).toBe(33.75);
  });
});

describe('bookingFreeHoursPerDay', () => {
  it('30min -> 0.25', () => {
    expect(bookingFreeHoursPerDay(30)).toBe(0.25);
  });
});

describe('bookingFreeHoursPerWeek', () => {
  it('30min -> 1.25', () => {
    expect(bookingFreeHoursPerWeek(30)).toBe(1.25);
  });
});

describe('bookingBufferHoursPerDay', () => {
  it('30min -> 2.25', () => {
    expect(bookingBufferHoursPerDay(30)).toBe(2.25);
  });
});

describe('bookingBufferHoursPerWeek', () => {
  it('30min -> 11.25', () => {
    expect(bookingBufferHoursPerWeek(30)).toBe(11.25);
  });
});

describe('bookingWindowHoursPerDayLabel', () => {
  it('-> 7h', () => {
    expect(bookingWindowHoursPerDayLabel()).toBe('7h');
  });
});

describe('bookingWindowHoursPerWeekLabel', () => {
  it('-> 35h', () => {
    expect(bookingWindowHoursPerWeekLabel()).toBe('35h');
  });
});

describe('bookingWindowMinutesPerDayLabel', () => {
  it('-> 420min', () => {
    expect(bookingWindowMinutesPerDayLabel()).toBe('420min');
  });
});

describe('bookingWindowMinutesPerWeekLabel', () => {
  it('-> 2100min', () => {
    expect(bookingWindowMinutesPerWeekLabel()).toBe('2100min');
  });
});

describe('bookingBufferLabel', () => {
  it('-> 15min', () => {
    expect(bookingBufferLabel()).toBe('15min');
  });
});

describe('bookingSlotStepLabel', () => {
  it('-> 30min', () => {
    expect(bookingSlotStepLabel()).toBe('30min');
  });
});

describe('bookingMinLeadLabel', () => {
  it('-> 2h', () => {
    expect(bookingMinLeadLabel()).toBe('2h');
  });
});

describe('bookingMaxLeadLabel', () => {
  it('-> 60d', () => {
    expect(bookingMaxLeadLabel()).toBe('60d');
  });
});

describe('bookingReminderOffsetsLabel', () => {
  it('-> 24h+1h', () => {
    expect(bookingReminderOffsetsLabel()).toBe('24h+1h');
  });
});

describe('bookingWindowLabelsJoined', () => {
  it('-> janelas', () => {
    expect(bookingWindowLabelsJoined()).toBe('09:00–12:00 e 14:00–18:00');
  });
});

describe('bookingBusinessWeekdaysLabel', () => {
  it('-> seg–sex', () => {
    expect(bookingBusinessWeekdaysLabel()).toBe('seg–sex');
  });
});

describe('bookingScheduleSummaryLabel', () => {
  it('-> resumo', () => {
    expect(bookingScheduleSummaryLabel()).toBe('seg–sex 09:00–12:00 e 14:00–18:00');
  });
});

describe('bookingScheduleTimezoneLabel', () => {
  it('-> resumo com fuso', () => {
    expect(bookingScheduleTimezoneLabel()).toContain('America/Sao_Paulo');
  });
});

describe('bookingScheduleBufferLabel', () => {
  it('-> resumo com buffer', () => {
    expect(bookingScheduleBufferLabel()).toContain('buffer 15min');
  });
});

describe('bookingScheduleReminderLabel', () => {
  it('-> resumo com lembretes', () => {
    expect(bookingScheduleReminderLabel()).toContain('lembretes 24h+1h');
  });
});

describe('bookingScheduleLeadLabel', () => {
  it('-> resumo com antecedência', () => {
    expect(bookingScheduleLeadLabel()).toContain('antecedência 2h–60d');
  });
});

describe('bookingScheduleFullLabel', () => {
  it('-> resumo completo', () => {
    expect(bookingScheduleFullLabel()).toContain('buffer 15min');
  });
});

describe('bookingWindowCountPerDay', () => {
  it('-> 2', () => {
    expect(bookingWindowCountPerDay()).toBe(2);
  });
});

describe('bookingWindowCountPerWeek', () => {
  it('-> 10', () => {
    expect(bookingWindowCountPerWeek()).toBe(10);
  });
});

describe('bookingMorningWindowMinutes', () => {
  it('-> 180', () => {
    expect(bookingMorningWindowMinutes()).toBe(180);
  });
});

describe('bookingAfternoonWindowMinutes', () => {
  it('-> 240', () => {
    expect(bookingAfternoonWindowMinutes()).toBe(240);
  });
});

describe('bookingMorningWindowHours', () => {
  it('-> 3', () => {
    expect(bookingMorningWindowHours()).toBe(3);
  });
});

describe('bookingAfternoonWindowHours', () => {
  it('-> 4', () => {
    expect(bookingAfternoonWindowHours()).toBe(4);
  });
});

describe('bookingAfternoonMinusMorningMinutes', () => {
  it('-> 60', () => {
    expect(bookingAfternoonMinusMorningMinutes()).toBe(60);
  });
});

describe('bookingMorningFractionOfDay', () => {
  it('-> 180/420', () => {
    expect(bookingMorningFractionOfDay()).toBe(180 / 420);
  });
});

describe('bookingAfternoonFractionOfDay', () => {
  it('-> 240/420', () => {
    expect(bookingAfternoonFractionOfDay()).toBe(240 / 420);
  });
});

describe('bookingMorningPercentOfDay', () => {
  it('-> 43', () => {
    expect(bookingMorningPercentOfDay()).toBe(43);
  });
});

describe('bookingAfternoonPercentOfDay', () => {
  it('-> 57', () => {
    expect(bookingAfternoonPercentOfDay()).toBe(57);
  });
});

describe('bookingMorningGridCount', () => {
  it('30min -> 6; inválida -> 0', () => {
    expect(bookingMorningGridCount(30)).toBe(6);
    expect(bookingMorningGridCount(0)).toBe(0);
  });
});

describe('bookingAfternoonGridCount', () => {
  it('30min -> 8; inválida -> 0', () => {
    expect(bookingAfternoonGridCount(30)).toBe(8);
    expect(bookingAfternoonGridCount(0)).toBe(0);
  });
});

describe('bookingMorningGridCountPerWeek', () => {
  it('30min -> 30', () => {
    expect(bookingMorningGridCountPerWeek(30)).toBe(30);
  });
});

describe('bookingAfternoonGridCountPerWeek', () => {
  it('30min -> 40', () => {
    expect(bookingAfternoonGridCountPerWeek(30)).toBe(40);
  });
});

describe('bookingMorningFirstGridTime', () => {
  it('30min -> 09:00', () => {
    expect(bookingMorningFirstGridTime(30)).toBe('09:00');
  });
});

describe('bookingMorningLastGridTime', () => {
  it('30min -> 11:30', () => {
    expect(bookingMorningLastGridTime(30)).toBe('11:30');
  });
});

describe('bookingAfternoonFirstGridTime', () => {
  it('30min -> 14:00', () => {
    expect(bookingAfternoonFirstGridTime(30)).toBe('14:00');
  });
});

describe('bookingAfternoonLastGridTime', () => {
  it('30min -> 17:30', () => {
    expect(bookingAfternoonLastGridTime(30)).toBe('17:30');
  });
});

describe('bookingMorningGridBounds', () => {
  it('30min -> 09:00/11:30', () => {
    expect(bookingMorningGridBounds(30)).toEqual({ first: '09:00', last: '11:30' });
  });
});

describe('bookingAfternoonGridBounds', () => {
  it('30min -> 14:00/17:30', () => {
    expect(bookingAfternoonGridBounds(30)).toEqual({ first: '14:00', last: '17:30' });
  });
});

describe('bookingGridBoundsByWindow', () => {
  it('30min -> manhã e tarde', () => {
    expect(bookingGridBoundsByWindow(30)).toEqual([
      { first: '09:00', last: '11:30' },
      { first: '14:00', last: '17:30' },
    ]);
  });
});

describe('bookingMorningGridBoundsLabel', () => {
  it('30min -> 09:00–11:30', () => {
    expect(bookingMorningGridBoundsLabel(30)).toBe('09:00–11:30');
  });
});

describe('bookingAfternoonGridBoundsLabel', () => {
  it('30min -> 14:00–17:30', () => {
    expect(bookingAfternoonGridBoundsLabel(30)).toBe('14:00–17:30');
  });
});

describe('bookingGridBoundsLabels', () => {
  it('30min -> manhã e tarde', () => {
    expect(bookingGridBoundsLabels(30)).toEqual(['09:00–11:30', '14:00–17:30']);
  });
});

describe('bookingGridBoundsLabelsJoined', () => {
  it('30min -> unidos', () => {
    expect(bookingGridBoundsLabelsJoined(30)).toBe('09:00–11:30 e 14:00–17:30');
  });
});

describe('bookingGridSummaryLabel', () => {
  it('30min -> slots', () => {
    expect(bookingGridSummaryLabel(30)).toContain('slots 09:00–11:30');
  });
});

describe('bookingGridCountSummaryLabel', () => {
  it('30min -> 14 slots/dia', () => {
    expect(bookingGridCountSummaryLabel(30)).toBe('14 slots/dia');
  });
});

describe('bookingGridCountPerWeekSummaryLabel', () => {
  it('30min -> 70 slots/semana', () => {
    expect(bookingGridCountPerWeekSummaryLabel(30)).toBe('70 slots/semana');
  });
});

describe('bookingMaxMeetingsPerDaySummaryLabel', () => {
  it('30min -> 9 reuniões/dia', () => {
    expect(bookingMaxMeetingsPerDaySummaryLabel(30)).toBe('9 reuniões/dia');
  });
});

describe('bookingMaxMeetingsPerWeekSummaryLabel', () => {
  it('30min -> 45 reuniões/semana', () => {
    expect(bookingMaxMeetingsPerWeekSummaryLabel(30)).toBe('45 reuniões/semana');
  });
});

describe('bookingCapacityPerDaySummaryLabel', () => {
  it('30min -> capacidade dia', () => {
    expect(bookingCapacityPerDaySummaryLabel(30)).toBe('14 slots/dia · 9 reuniões/dia');
  });
});

describe('bookingCapacityPerWeekSummaryLabel', () => {
  it('30min -> capacidade semana', () => {
    expect(bookingCapacityPerWeekSummaryLabel(30)).toBe('70 slots/semana · 45 reuniões/semana');
  });
});

describe('bookingCapacitySummaryLabel', () => {
  it('30min -> capacidade completa', () => {
    expect(bookingCapacitySummaryLabel(30)).toContain('14 slots/dia');
  });
});

describe('bookingOccupancyPerDaySummaryLabel', () => {
  it('30min -> ocupação 96%/dia', () => {
    expect(bookingOccupancyPerDaySummaryLabel(30)).toBe('ocupação 96%/dia');
  });
});

describe('bookingOccupancyPerWeekSummaryLabel', () => {
  it('30min -> ocupação 96%/semana', () => {
    expect(bookingOccupancyPerWeekSummaryLabel(30)).toBe('ocupação 96%/semana');
  });
});

describe('bookingFreePerDaySummaryLabel', () => {
  it('30min -> livre 4%/dia', () => {
    expect(bookingFreePerDaySummaryLabel(30)).toBe('livre 4%/dia');
  });
});

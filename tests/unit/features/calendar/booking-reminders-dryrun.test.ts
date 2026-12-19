import { describe, expect, it } from 'vitest';
import { selectBookingReminderDryRun } from '../../../../src/features/calendar/booking-reminders-dryrun';

// Seg 2026-12-14 10:00 America/Sao_Paulo.
const START = new Date('2026-12-14T13:00:00Z');
const confirmed = { bookingId: 'activity-1', start: START, status: 'confirmed' as const };

describe('booking-reminders-dryrun (seleção sem envio)', () => {
  it('fronteiras das janelas 24h/1h: início inclusivo, fim exclusivo', () => {
    const at24 = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-13T13:00:00Z'),
    });
    expect(at24.payloads.map((item) => item.offsetHours)).toEqual([24]);

    const before24 = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-13T12:59:59Z'),
    });
    expect(before24.payloads).toEqual([]);

    // Exatamente 1h antes a janela 24h fecha e só a de 1h vale.
    const at1 = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-14T12:00:00Z'),
    });
    expect(at1.payloads.map((item) => item.offsetHours)).toEqual([1]);

    const atStart = selectBookingReminderDryRun([confirmed], { now: START });
    expect(atStart.payloads).toEqual([]);
  });

  it('payload simulado sem PII: só id interno e chave de dedup', () => {
    const { payloads } = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-13T13:05:00Z'),
    });
    expect(payloads).toEqual([
      {
        dedupKey: 'booking-reminder:activity-1:24h',
        bookingId: 'activity-1',
        channel: 'email',
        offsetHours: 24,
        sendAt: '2026-12-13T13:00:00.000Z',
        meetingStart: '2026-12-14T13:00:00.000Z',
        simulated: true,
      },
    ]);
    expect(JSON.stringify(payloads)).not.toMatch(/@|email.*[a-z]+\.[a-z]+/i);
  });

  it('cancelado/remarcado/no-show/concluído e opt-out suprimem com motivo', () => {
    const now = new Date('2026-12-13T13:05:00Z');
    for (const status of ['cancelled', 'rescheduled', 'no_show', 'completed'] as const) {
      const result = selectBookingReminderDryRun([{ ...confirmed, status }], { now });
      expect(result.payloads).toEqual([]);
      expect(result.suppressed).toEqual([
        { bookingId: 'activity-1', offsetHours: null, reason: 'status_not_confirmed' },
      ]);
    }
    const optOut = selectBookingReminderDryRun([{ ...confirmed, optOut: true }], { now });
    expect(optOut.payloads).toEqual([]);
    expect(optOut.suppressed[0].reason).toBe('opt_out');
  });

  it('quiet hours 22h–7h SP suprime e volta a elegível fora da janela', () => {
    // Reunião seg 23:30 SP; lembrete 1h cairia 22:30 SP (silencioso).
    const lateStart = new Date('2026-12-15T02:30:00Z');
    const late = { bookingId: 'activity-2', start: lateStart, status: 'confirmed' as const };
    const quiet = selectBookingReminderDryRun([late], {
      now: new Date('2026-12-15T01:30:00Z'), // 22:30 SP
    });
    expect(quiet.payloads).toEqual([]);
    expect(quiet.suppressed).toEqual([
      { bookingId: 'activity-2', offsetHours: 1, reason: 'quiet_hours' },
    ]);

    // 06:59 SP ainda silencioso; 07:00 SP libera (janela 24h de reunião 10:00 SP).
    const early = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-13T09:59:00Z'), // dom 06:59 SP, antes da janela 24h
    });
    expect(early.payloads).toEqual([]);
    const morning = selectBookingReminderDryRun(
      [{ bookingId: 'activity-3', start: new Date('2026-12-14T10:00:00Z'), status: 'confirmed' }],
      { now: new Date('2026-12-13T10:00:00Z') }, // dom 07:00 SP, fronteira 24h
    );
    expect(morning.payloads.map((item) => item.offsetHours)).toEqual([24]);
  });

  it('idempotência: já disparado e duplicado na entrada não geram payload', () => {
    const now = new Date('2026-12-13T13:05:00Z');
    const sent = selectBookingReminderDryRun([confirmed], {
      now,
      alreadySentKeys: new Set(['booking-reminder:activity-1:24h']),
    });
    expect(sent.payloads).toEqual([]);
    expect(sent.suppressed[0].reason).toBe('already_sent');

    const duplicated = selectBookingReminderDryRun([confirmed, confirmed], { now });
    expect(duplicated.payloads).toHaveLength(1);
    expect(duplicated.suppressed).toEqual([
      { bookingId: 'activity-1', offsetHours: 24, reason: 'duplicate_in_input' },
    ]);
  });

  it('janelas configuráveis substituem o default 24h/1h', () => {
    const result = selectBookingReminderDryRun([confirmed], {
      now: new Date('2026-12-14T10:00:00Z'), // 3h antes
      config: { offsetsHours: [48, 3] },
    });
    expect(result.payloads.map((item) => item.dedupKey)).toEqual([
      'booking-reminder:activity-1:3h',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildBookingIcsUpdate,
  planBookingReminders,
  recalculateBookingReminders,
  selectDueBookingReminders,
} from '../../../../src/features/calendar/booking-reminders';

const START = new Date('2026-12-14T13:00:00Z'); // seg 10:00 America/Sao_Paulo
const NOW = new Date('2026-12-13T12:00:00Z');
const INPUT = {
  bookingId: 'activity-1',
  start: START,
  recipientEmail: 'cliente@empresa.example',
  now: NOW,
};

describe('booking-reminders (contrato 24h+1h)', () => {
  it('plano determinístico com chave de dedup por booking+offset', () => {
    const plan = planBookingReminders(INPUT);
    expect(plan).toHaveLength(2);
    expect(plan[0]).toMatchObject({
      dedupKey: 'booking-reminder:activity-1:24h',
      channel: 'email',
      offsetHours: 24,
      sendAt: '2026-12-13T13:00:00.000Z',
      status: 'planned',
    });
    expect(plan[1].dedupKey).toBe('booking-reminder:activity-1:1h');
  });

  it('reagendar cancela as chaves antigas e gera plano novo', () => {
    const previous = planBookingReminders(INPUT);
    const newStart = new Date('2026-12-15T13:00:00Z');
    const { cancelledKeys, reminders } = recalculateBookingReminders(previous, {
      ...INPUT,
      start: newStart,
    });
    expect(cancelledKeys).toEqual([
      'booking-reminder:activity-1:24h',
      'booking-reminder:activity-1:1h',
    ]);
    expect(reminders[0].sendAt).toBe('2026-12-14T13:00:00.000Z');
  });

  it('cancelar a reunião cancela o plano sem gerar outro', () => {
    const { cancelledKeys, reminders } = recalculateBookingReminders(
      planBookingReminders(INPUT),
      null,
    );
    expect(cancelledKeys).toHaveLength(2);
    expect(reminders).toEqual([]);
  });

  it('worker só dispara vencido, não enviado e antes da reunião', () => {
    const plan = planBookingReminders(INPUT);
    const due = selectDueBookingReminders(plan, {
      now: new Date('2026-12-13T13:05:00Z'),
      meetingStart: START,
      alreadySentKeys: new Set(),
    });
    expect(due.map((item) => item.offsetHours)).toEqual([24]);

    const deduped = selectDueBookingReminders(plan, {
      now: new Date('2026-12-14T12:05:00Z'),
      meetingStart: START,
      alreadySentKeys: new Set(['booking-reminder:activity-1:24h']),
    });
    expect(deduped.map((item) => item.offsetHours)).toEqual([1]);

    expect(
      selectDueBookingReminders(plan, {
        now: START,
        meetingStart: START,
        alreadySentKeys: new Set(),
      }),
    ).toEqual([]);
  });

  it('ICS de cancelamento usa mesmo UID, METHOD:CANCEL e SEQUENCE', () => {
    const ics = buildBookingIcsUpdate({
      uid: 'booking-activity-1@birthhub360',
      title: 'Reunião com João',
      start: START,
      end: new Date(START.getTime() + 30 * 60_000),
      organizerEmail: 'sdr@birthhub360.example',
      attendeeEmails: ['cliente@empresa.example'],
      sequence: 1,
      cancelled: true,
    });
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('UID:booking-activity-1@birthhub360');
    expect(ics).toContain('SEQUENCE:1');
    expect(ics).toContain('STATUS:CANCELLED');
  });
});

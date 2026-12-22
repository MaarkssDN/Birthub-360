import { computeBookingReminderPlan } from './booking-availability.js';

/**
 * Lembretes do booking nativo — contrato executável (deliberação 2026-12-13:
 * e-mail 24h + 1h antes, WhatsApp adiado, destinatários simulados em teste).
 *
 * Esta fatia entrega o plano determinístico com chave de deduplicação e a
 * seleção do que está vencido para disparo. Persistência do plano e o worker
 * que dispara são fatia própria (schema/fila têm donos próprios) — aqui nada
 * é enviado nem marcado como agendado sem essa persistência existir.
 */

export interface BookingReminder {
  /** Chave estável p/ dedup do disparo: mesmo booking+offset nunca dispara 2x. */
  dedupKey: string;
  bookingId: string;
  channel: 'email';
  offsetHours: 24 | 1;
  sendAt: string;
  recipientEmail: string;
  status: 'planned' | 'cancelled';
}

export interface BookingReminderInput {
  bookingId: string;
  start: Date;
  recipientEmail: string;
  now?: Date;
}

export function planBookingReminders(input: BookingReminderInput): BookingReminder[] {
  return computeBookingReminderPlan(input.start, input.now ?? new Date()).map((item) => ({
    dedupKey: `booking-reminder:${input.bookingId}:${item.offsetHours}h`,
    bookingId: input.bookingId,
    channel: item.channel,
    offsetHours: item.offsetHours,
    sendAt: item.sendAt,
    recipientEmail: input.recipientEmail,
    status: 'planned' as const,
  }));
}

/**
 * Reagendamento recalcula os lembretes: o plano antigo é cancelado por chave
 * (nunca dispara no horário velho) e um plano novo é gerado p/ o novo início.
 * Cancelamento da reunião = só o plano cancelado, sem plano novo.
 */
export function recalculateBookingReminders(
  previous: BookingReminder[],
  next: BookingReminderInput | null,
): { cancelledKeys: string[]; reminders: BookingReminder[] } {
  const cancelledKeys = previous
    .filter((item) => item.status === 'planned')
    .map((item) => item.dedupKey);
  return {
    cancelledKeys,
    reminders: next ? planBookingReminders(next) : [],
  };
}

/**
 * O que o worker deve disparar agora: planejado, vencido, reunião ainda não
 * começou e chave ainda não disparada (dedup entre execuções do worker).
 */
export function selectDueBookingReminders(
  reminders: BookingReminder[],
  input: { now: Date; meetingStart: Date; alreadySentKeys: ReadonlySet<string> },
): BookingReminder[] {
  if (input.now.getTime() >= input.meetingStart.getTime()) return [];
  return reminders.filter(
    (item) =>
      item.status === 'planned' &&
      new Date(item.sendAt).getTime() <= input.now.getTime() &&
      !input.alreadySentKeys.has(item.dedupKey),
  );
}

/**
 * ICS de cancelamento/reagendamento (compat Google/Outlook, R6/R8): mesmo UID
 * estável do convite, METHOD:CANCEL ou REQUEST com SEQUENCE incrementado —
 * é o contrato que o Nico 57 usa ao ligar update/delete no Google Calendar.
 */
export function buildBookingIcsUpdate(input: {
  uid: string;
  title: string;
  start: Date;
  end: Date;
  organizerEmail: string;
  attendeeEmails: string[];
  sequence: number;
  cancelled: boolean;
}): string {
  const stamp = (date: Date) =>
    date
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z/, 'Z');
  const escapeIcs = (value: string) =>
    value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Birth Hub 360//Booking Nativo//PT-BR',
    'CALSCALE:GREGORIAN',
    `METHOD:${input.cancelled ? 'CANCEL' : 'REQUEST'}`,
    'BEGIN:VEVENT',
    `UID:${escapeIcs(input.uid)}`,
    `SEQUENCE:${input.sequence}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(input.start)}`,
    `DTEND:${stamp(input.end)}`,
    `SUMMARY:${escapeIcs(input.title)}`,
    `ORGANIZER:mailto:${input.organizerEmail}`,
    ...input.attendeeEmails
      .filter((email) => email?.trim())
      .map((email) => `ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:${email}`),
    `STATUS:${input.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

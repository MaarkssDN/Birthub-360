/**
 * Lembretes do booking — seleção dry-run (Otto 45).
 *
 * Camada pura sobre o contrato de `booking-reminders.ts`: decide, para um
 * instante `now`, quais lembretes SERIAM disparados, sem fila, sem provedor
 * e sem envio. O payload simulado carrega só o id interno do agendamento —
 * nenhum e-mail/nome/telefone (PII fica com quem persiste/dispara, fatia
 * própria com schema/fila dos donos).
 *
 * Regras:
 * - janelas configuráveis (default deliberação: 24h e 1h antes); cada
 *   janela vale de `start - offset` até a próxima janela menor (ou o
 *   início, na menor) — fronteira inicial inclusiva, final exclusiva;
 * - só agendamento `confirmed` gera lembrete: cancelado, remarcado
 *   (o novo horário é outro agendamento confirmado), no-show e concluído
 *   são suprimidos com motivo;
 * - opt-out suprime com motivo, nunca gera payload;
 * - quiet hours (default 22h–7h America/Sao_Paulo) suprimem o disparo
 *   naquele instante com motivo `quiet_hours` — adia, não cancela: fora
 *   da janela silenciosa o mesmo lembrete volta a ser elegível;
 * - idempotência pela mesma chave do contrato
 *   (`booking-reminder:<bookingId>:<offset>h`): chave já disparada ou
 *   duplicada na entrada nunca gera segundo payload.
 */

export type BookingReminderDryRunStatus =
  | 'confirmed'
  | 'cancelled'
  | 'rescheduled'
  | 'no_show'
  | 'completed';

export interface BookingReminderDryRunAppointment {
  bookingId: string;
  start: Date;
  status: BookingReminderDryRunStatus;
  /** Supressão por opt-out do destinatário (sem identificar quem). */
  optOut?: boolean;
}

export interface BookingReminderDryRunConfig {
  /** Janelas em horas antes do início. Default [24, 1]. */
  offsetsHours?: readonly number[];
  /** Janela silenciosa local [startHour, endHour). Default 22h–7h. */
  quietHours?: { startHour: number; endHour: number; timeZone?: string };
}

export interface BookingReminderDryRunPayload {
  dedupKey: string;
  bookingId: string;
  channel: 'email';
  offsetHours: number;
  sendAt: string;
  meetingStart: string;
  /** Sempre true nesta fatia: nada é enviado. */
  simulated: true;
}

export type BookingReminderSuppressionReason =
  | 'status_not_confirmed'
  | 'opt_out'
  | 'quiet_hours'
  | 'already_sent'
  | 'duplicate_in_input';

export interface BookingReminderSuppression {
  bookingId: string;
  offsetHours: number | null;
  reason: BookingReminderSuppressionReason;
}

const DEFAULT_OFFSETS_HOURS = [24, 1] as const;
const DEFAULT_QUIET = { startHour: 22, endHour: 7, timeZone: 'America/Sao_Paulo' };

function normalizeOffsets(offsets: readonly number[] | undefined): number[] {
  const raw = offsets ?? DEFAULT_OFFSETS_HOURS;
  return [...new Set(raw.filter((value) => Number.isFinite(value) && value > 0))].sort(
    (a, b) => b - a,
  );
}

function localHour(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  return Number(parts.find((part) => part.type === 'hour')?.value ?? '0') % 24;
}

function inQuietHours(now: Date, quiet: { startHour: number; endHour: number; timeZone: string }) {
  const hour = localHour(now, quiet.timeZone);
  return quiet.startHour <= quiet.endHour
    ? hour >= quiet.startHour && hour < quiet.endHour
    : hour >= quiet.startHour || hour < quiet.endHour;
}

export function selectBookingReminderDryRun(
  appointments: readonly BookingReminderDryRunAppointment[],
  input: {
    now: Date;
    alreadySentKeys?: ReadonlySet<string>;
    config?: BookingReminderDryRunConfig;
  },
): { payloads: BookingReminderDryRunPayload[]; suppressed: BookingReminderSuppression[] } {
  const offsets = normalizeOffsets(input.config?.offsetsHours);
  const quiet = { ...DEFAULT_QUIET, ...input.config?.quietHours };
  const alreadySent = input.alreadySentKeys ?? new Set<string>();
  const quietNow = inQuietHours(input.now, quiet);
  const seenKeys = new Set<string>();
  const payloads: BookingReminderDryRunPayload[] = [];
  const suppressed: BookingReminderSuppression[] = [];

  for (const appointment of appointments) {
    if (appointment.status !== 'confirmed') {
      suppressed.push({
        bookingId: appointment.bookingId,
        offsetHours: null,
        reason: 'status_not_confirmed',
      });
      continue;
    }
    if (appointment.optOut) {
      suppressed.push({ bookingId: appointment.bookingId, offsetHours: null, reason: 'opt_out' });
      continue;
    }

    offsets.forEach((offsetHours, index) => {
      const sendAtMs = appointment.start.getTime() - offsetHours * 60 * 60_000;
      const windowEndMs =
        index + 1 < offsets.length
          ? appointment.start.getTime() - offsets[index + 1] * 60 * 60_000
          : appointment.start.getTime();
      const nowMs = input.now.getTime();
      if (nowMs < sendAtMs || nowMs >= windowEndMs) return;

      const dedupKey = `booking-reminder:${appointment.bookingId}:${offsetHours}h`;
      if (alreadySent.has(dedupKey)) {
        suppressed.push({ bookingId: appointment.bookingId, offsetHours, reason: 'already_sent' });
        return;
      }
      if (seenKeys.has(dedupKey)) {
        suppressed.push({
          bookingId: appointment.bookingId,
          offsetHours,
          reason: 'duplicate_in_input',
        });
        return;
      }
      if (quietNow) {
        suppressed.push({ bookingId: appointment.bookingId, offsetHours, reason: 'quiet_hours' });
        return;
      }
      seenKeys.add(dedupKey);
      payloads.push({
        dedupKey,
        bookingId: appointment.bookingId,
        channel: 'email',
        offsetHours,
        sendAt: new Date(sendAtMs).toISOString(),
        meetingStart: appointment.start.toISOString(),
        simulated: true,
      });
    });
  }

  return { payloads, suppressed };
}

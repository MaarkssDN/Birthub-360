/**
 * Disponibilidade do booking nativo (Fatia 1, deliberação Marcelo 2026-12-13).
 *
 * Regras fechadas: segunda a sexta, janelas 09:00–12:00 e 14:00–18:00 em
 * America/Sao_Paulo, fim de semana indisponível, antecedência mínima de 2h e
 * máxima de 60 dias, buffer de 15min após cada reunião. Configurável por
 * usuário é evolução futura (exige schema — dono de schema decide); até lá
 * estas constantes são a fonte única, sem motor paralelo.
 *
 * Módulo puro (sem I/O) para ser testável isoladamente. `busy` traz intervalos
 * já ocupados do host; o fim de uma Activity existente é inferido do
 * `durationMin` do link porque Activity não persiste duração/fim (dívida R5
 * declarada na spec — persistir exige schema).
 */

export const BOOKING_TIMEZONE = 'America/Sao_Paulo';
export const BOOKING_WINDOWS: ReadonlyArray<readonly [number, number]> = [
  [9 * 60, 12 * 60],
  [14 * 60, 18 * 60],
];
export const BOOKING_BUFFER_MIN = 15;
export const BOOKING_MIN_LEAD_MS = 2 * 60 * 60_000;
export const BOOKING_MAX_LEAD_MS = 60 * 24 * 60 * 60_000;
/** Grade de horários de início oferecidos ao visitante. */
export const BOOKING_SLOT_STEP_MIN = 30;

export interface BusyInterval {
  start: Date;
  end: Date;
}

export type BookingSlotRejection =
  | 'invalid_date'
  | 'weekend'
  | 'outside_window'
  | 'too_soon'
  | 'too_far'
  | 'conflict';

/** Offset (ms) de um fuso IANA num instante, via Intl (sem dependência nova). */
function timeZoneOffsetMs(timeZone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Converte data+hora de parede no fuso do booking para o instante UTC real.
 * Substitui o `new Date(\`${date}T${time}:00\`)` antigo, que interpretava no
 * fuso do servidor.
 */
export function bookingWallTimeToUtc(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute);
  const offset = timeZoneOffsetMs(BOOKING_TIMEZONE, new Date(guessUtc));
  return new Date(guessUtc - offset);
}

/** Dia da semana (0=domingo) da data de parede, independente do fuso do servidor. */
export function bookingWeekday(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
}

function isRealDate(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function minutesOfDay(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function formatMinutes(total: number): string {
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Conflito por intervalo com buffer: o candidato [start, end+buffer) não pode
 * tocar nenhum ocupado [busyStart, busyEnd+buffer). Reunião 09:00–09:30 com
 * buffer bloqueia início às 09:30 (buffer até 09:45) e libera 10:00 na grade.
 */
export function hasBookingConflict(
  start: Date,
  end: Date,
  busy: BusyInterval[],
  bufferMin: number = BOOKING_BUFFER_MIN,
): boolean {
  const bufferMs = bufferMin * 60_000;
  return busy.some(
    (interval) =>
      start.getTime() < interval.end.getTime() + bufferMs &&
      interval.start.getTime() < end.getTime() + bufferMs,
  );
}

export interface BookingSlotInput {
  date: string;
  time: string;
  durationMin: number;
  busy: BusyInterval[];
  now?: Date;
}

/** Valida um horário pedido; devolve o motivo da recusa ou null se está livre. */
export function validateBookingSlot(input: BookingSlotInput): BookingSlotRejection | null {
  const now = input.now ?? new Date();
  if (!isRealDate(input.date)) return 'invalid_date';
  const weekday = bookingWeekday(input.date);
  if (weekday === 0 || weekday === 6) return 'weekend';

  const startMin = minutesOfDay(input.time);
  const endMin = startMin + input.durationMin;
  const insideWindow = BOOKING_WINDOWS.some(
    ([windowStart, windowEnd]) => startMin >= windowStart && endMin <= windowEnd,
  );
  if (!insideWindow) return 'outside_window';

  const start = bookingWallTimeToUtc(input.date, input.time);
  if (start.getTime() - now.getTime() < BOOKING_MIN_LEAD_MS) return 'too_soon';
  if (start.getTime() - now.getTime() > BOOKING_MAX_LEAD_MS) return 'too_far';

  const end = new Date(start.getTime() + input.durationMin * 60_000);
  if (hasBookingConflict(start, end, input.busy)) return 'conflict';
  return null;
}

/** Horários de início livres do dia, na grade de 30min, já sem os ocupados. */
export function computeAvailableSlots(input: {
  date: string;
  durationMin: number;
  busy: BusyInterval[];
  now?: Date;
}): string[] {
  const slots: string[] = [];
  for (const [windowStart, windowEnd] of BOOKING_WINDOWS) {
    for (
      let startMin = windowStart;
      startMin + input.durationMin <= windowEnd;
      startMin += BOOKING_SLOT_STEP_MIN
    ) {
      const time = formatMinutes(startMin);
      if (validateBookingSlot({ ...input, time }) === null) slots.push(time);
    }
  }
  return slots;
}

export interface BookingReminderPlanItem {
  channel: 'email';
  offsetHours: 24 | 1;
  sendAt: string;
}

/**
 * Contrato de lembretes (deliberação: e-mail 24h + 1h antes; WhatsApp adiado).
 * Fatia 1 prepara o plano recalculável a partir do início da reunião — quem
 * persiste/dispara é o worker de lembretes (fatia própria); aqui nada é
 * enviado nem prometido como agendado. Lembrete já vencido sai do plano.
 */
export function computeBookingReminderPlan(
  start: Date,
  now: Date = new Date(),
): BookingReminderPlanItem[] {
  return ([24, 1] as const)
    .map((offsetHours) => ({
      channel: 'email' as const,
      offsetHours,
      sendAt: new Date(start.getTime() - offsetHours * 60 * 60_000).toISOString(),
    }))
    .filter((item) => new Date(item.sendAt).getTime() > now.getTime());
}

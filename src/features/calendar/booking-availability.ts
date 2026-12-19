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

/**
 * Funde intervalos ocupados de fontes distintas (agenda interna + busy
 * externo Google, Fatia 6) num conjunto ordenado e sem sobreposição, para
 * `computeAvailableSlots`/`hasBookingConflict` consumirem uma lista só.
 * Intervalos inválidos (fim <= início) são descartados; adjacentes fundem.
 */
export function mergeBusyIntervals(...sources: BusyInterval[][]): BusyInterval[] {
  const valid = sources
    .flat()
    .filter((interval) => interval.end.getTime() > interval.start.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: BusyInterval[] = [];
  for (const interval of valid) {
    const last = merged[merged.length - 1];
    if (last && interval.start.getTime() <= last.end.getTime()) {
      if (interval.end.getTime() > last.end.getTime()) {
        merged[merged.length - 1] = { start: last.start, end: interval.end };
      }
    } else {
      merged.push({ start: interval.start, end: interval.end });
    }
  }
  return merged;
}

export interface BookingReminderPlanDiff {
  /** Lembretes do plano antigo que não valem mais (cancelar no worker). */
  cancel: BookingReminderPlanItem[];
  /** Lembretes do plano novo a agendar. */
  create: BookingReminderPlanItem[];
}

/**
 * Recálculo de lembretes no reagendamento/cancelamento (deliberação:
 * lembretes recalculados). Puro: quem persiste/dispara é o worker; aqui só
 * o diff entre o plano do início antigo e o do novo (`newStart = null` =
 * cancelamento, cancela tudo que ainda estava futuro). Item idêntico
 * (mesmo offset e mesmo sendAt) não entra em nenhum dos lados.
 */
export function diffBookingReminderPlan(
  oldStart: Date,
  newStart: Date | null,
  now: Date = new Date(),
): BookingReminderPlanDiff {
  const oldPlan = computeBookingReminderPlan(oldStart, now);
  const newPlan = newStart ? computeBookingReminderPlan(newStart, now) : [];
  const key = (item: BookingReminderPlanItem) => `${item.offsetHours}@${item.sendAt}`;
  const newKeys = new Set(newPlan.map(key));
  const oldKeys = new Set(oldPlan.map(key));
  return {
    cancel: oldPlan.filter((item) => !newKeys.has(key(item))),
    create: newPlan.filter((item) => !oldKeys.has(key(item))),
  };
}

/** Fim do slot (start + duração); duração inválida devolve null. */
export function bookingSlotEnd(start: Date, durationMin: number): Date | null {
  if (!Number.isFinite(durationMin) || durationMin <= 0) return null;
  if (Number.isNaN(start.getTime())) return null;
  return new Date(start.getTime() + durationMin * 60_000);
}

/** Fim ocupado incluindo buffer pós-reunião (default BOOKING_BUFFER_MIN). */
export function bookingBusyEnd(
  start: Date,
  durationMin: number,
  bufferMin: number = BOOKING_BUFFER_MIN,
): Date | null {
  if (!Number.isFinite(bufferMin) || bufferMin < 0) return null;
  return bookingSlotEnd(start, durationMin + bufferMin);
}

/** Dia útil de booking (seg–sex); data inválida devolve false. */
export function isBookingBusinessDay(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isRealDate(date)) return false;
  const weekday = bookingWeekday(date);
  return weekday >= 1 && weekday <= 5;
}

/** Próximo dia útil após a data (exclusivo); inválida devolve null. */
export function nextBookingBusinessDay(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isRealDate(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  for (let offset = 1; offset <= 7; offset += 1) {
    const next = new Date(Date.UTC(year, month - 1, day + offset, 12));
    const iso = next.toISOString().slice(0, 10);
    if (isBookingBusinessDay(iso)) return iso;
  }
  return null;
}

/** Dias úteis no intervalo fechado [from,to]; inválido/invertido = []. */
export function bookingBusinessDaysBetween(from: string, to: string): string[] {
  if (!isBookingBusinessDay(from) && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return [];
  if (!isRealDate(from) || !isRealDate(to) || from > to) return [];
  const days: string[] = [];
  let cursor: string | null = from;
  while (cursor && cursor <= to) {
    if (isBookingBusinessDay(cursor)) days.push(cursor);
    const [y, m, d] = cursor.split('-').map(Number);
    cursor = new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
    if (days.length > 366) break;
  }
  return days;
}

/** Minutos de janela por dia útil (soma das BOOKING_WINDOWS). */
export function bookingWindowMinutesPerDay(): number {
  return BOOKING_WINDOWS.reduce((total, [start, end]) => total + end - start, 0);
}

/** Máximo teórico de reuniões/dia sem busy (janela ÷ duração+buffer). */
export function bookingMaxMeetingsPerDay(durationMin: number): number {
  if (!Number.isFinite(durationMin) || durationMin <= 0) return 0;
  return Math.floor(bookingWindowMinutesPerDay() / (durationMin + BOOKING_BUFFER_MIN));
}

/** Hora HH:MM dentro de alguma janela (início inclusivo, fim exclusivo). */
export function isBookingTimeInWindow(time: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(time)) return false;
  const minutes = minutesOfDay(time);
  if (minutes < 0 || minutes >= 24 * 60) return false;
  return BOOKING_WINDOWS.some(([start, end]) => minutes >= start && minutes < end);
}

/** Horários de início da grade (passo BOOKING_SLOT_STEP_MIN) nas janelas. */
export function bookingGridTimes(durationMin: number): string[] {
  if (!Number.isFinite(durationMin) || durationMin <= 0) return [];
  const times: string[] = [];
  for (const [start, end] of BOOKING_WINDOWS) {
    for (let t = start; t + durationMin <= end; t += BOOKING_SLOT_STEP_MIN) {
      times.push(formatMinutes(t));
    }
  }
  return times;
}

/** Hora alinhada à grade de 30min dentro da janela. */
export function isBookingGridTime(time: string, durationMin: number): boolean {
  return bookingGridTimes(durationMin).includes(time);
}

/** Próximo horário da grade após `time` (exclusivo) ou null. */
export function nextBookingGridTime(time: string, durationMin: number): string | null {
  return bookingGridTimes(durationMin).find((candidate) => candidate > time) ?? null;
}

/** Horário anterior da grade antes de `time` (exclusivo) ou null. */
export function previousBookingGridTime(time: string, durationMin: number): string | null {
  const earlier = bookingGridTimes(durationMin).filter((candidate) => candidate < time);
  return earlier.at(-1) ?? null;
}

/** Quantidade de horários da grade para a duração. */
export function bookingGridCount(durationMin: number): number {
  return bookingGridTimes(durationMin).length;
}

/** Primeiro e último horários da grade, ou null sem grade. */
export function bookingGridBounds(
  durationMin: number,
): { first: string; last: string } | null {
  const times = bookingGridTimes(durationMin);
  if (times.length === 0) return null;
  return { first: times[0], last: times[times.length - 1] };
}

/** Grade separada por janela (manhã/tarde na configuração atual). */
export function bookingGridTimesByWindow(durationMin: number): string[][] {
  if (!Number.isFinite(durationMin) || durationMin <= 0) return BOOKING_WINDOWS.map(() => []);
  return BOOKING_WINDOWS.map(([start, end]) => {
    const times: string[] = [];
    for (let t = start; t + durationMin <= end; t += BOOKING_SLOT_STEP_MIN) {
      times.push(formatMinutes(t));
    }
    return times;
  });
}

/** Rótulos das janelas, ex.: ["09:00–12:00", "14:00–18:00"]. */
export function bookingWindowLabels(): string[] {
  return BOOKING_WINDOWS.map(([start, end]) => `${formatMinutes(start)}–${formatMinutes(end)}`);
}

/** Limites de antecedência em horas/dias para exibição. */
export function bookingLeadBounds(): { minHours: number; maxDays: number } {
  return {
    minHours: BOOKING_MIN_LEAD_MS / 3_600_000,
    maxDays: BOOKING_MAX_LEAD_MS / 86_400_000,
  };
}

/** Buffer após reunião em minutos (deliberação Marcelo). */
export function bookingBufferMinutes(): number {
  return BOOKING_BUFFER_MIN;
}

/** Fuso do booking (deliberação Marcelo). */
export function bookingTimezone(): string {
  return BOOKING_TIMEZONE;
}

/** Offsets de lembrete em horas (deliberação: 24h + 1h). */
export function bookingReminderOffsetsHours(): number[] {
  return [24, 1];
}

/** Passo da grade de horários em minutos. */
export function bookingSlotStepMinutes(): number {
  return BOOKING_SLOT_STEP_MIN;
}

/** Dias úteis do booking (0=domingo): seg–sex. */
export function bookingBusinessWeekdays(): number[] {
  return [1, 2, 3, 4, 5];
}

/** Resumo da configuração deliberada do booking. */
export function bookingConfigSummary(): {
  timezone: string;
  windows: string[];
  bufferMin: number;
  lead: { minHours: number; maxDays: number };
  reminderOffsetsHours: number[];
} {
  return {
    timezone: bookingTimezone(),
    windows: bookingWindowLabels(),
    bufferMin: bookingBufferMinutes(),
    lead: bookingLeadBounds(),
    reminderOffsetsHours: bookingReminderOffsetsHours(),
  };
}

/** Fim de semana (indisponível) ou data inválida. */
export function isBookingWeekend(date: string): boolean {
  return !isBookingBusinessDay(date);
}

/** Janela do almoço entre as janelas, ou null. */
export function bookingLunchBreakLabel(): string | null {
  if (BOOKING_WINDOWS.length < 2) return null;
  return `${formatMinutes(BOOKING_WINDOWS[0][1])}–${formatMinutes(BOOKING_WINDOWS[1][0])}`;
}

/** Duração do almoço em minutos. */
export function bookingLunchBreakMinutes(): number {
  if (BOOKING_WINDOWS.length < 2) return 0;
  return BOOKING_WINDOWS[1][0] - BOOKING_WINDOWS[0][1];
}

/** Horário de abertura do dia (primeira janela). */
export function bookingDayOpenLabel(): string {
  return formatMinutes(BOOKING_WINDOWS[0][0]);
}

/** Horário de fechamento do dia (última janela). */
export function bookingDayCloseLabel(): string {
  return formatMinutes(BOOKING_WINDOWS[BOOKING_WINDOWS.length - 1][1]);
}

/** Rótulo do expediente completo do dia. */
export function bookingDaySpanLabel(): string {
  return `${bookingDayOpenLabel()}–${bookingDayCloseLabel()}`;
}

/** Minutos entre abertura e fechamento do dia (inclui almoço). */
export function bookingDaySpanMinutes(): number {
  return BOOKING_WINDOWS[BOOKING_WINDOWS.length - 1][1] - BOOKING_WINDOWS[0][0];
}

/** Horas úteis por dia (janelas sem almoço). */
export function bookingWindowHoursPerDay(): number {
  return bookingWindowMinutesPerDay() / 60;
}

/** Minutos úteis por semana (5 dias úteis). */
export function bookingWindowMinutesPerWeek(): number {
  return bookingWindowMinutesPerDay() * bookingBusinessWeekdays().length;
}

/** Horas úteis por semana. */
export function bookingWindowHoursPerWeek(): number {
  return bookingWindowMinutesPerWeek() / 60;
}

/** Máximo de reuniões por semana para a duração. */
export function bookingMaxMeetingsPerWeek(durationMin: number): number {
  return bookingMaxMeetingsPerDay(durationMin) * bookingBusinessWeekdays().length;
}

/** Slots da grade por semana para a duração. */
export function bookingGridCountPerWeek(durationMin: number): number {
  return bookingGridCount(durationMin) * bookingBusinessWeekdays().length;
}

/** Minutos de buffer por semana no máximo de reuniões. */
export function bookingBufferMinutesPerWeek(durationMin: number): number {
  return bookingMaxMeetingsPerWeek(durationMin) * BOOKING_BUFFER_MIN;
}

/** Minutos de reunião por semana no máximo. */
export function bookingMeetingMinutesPerWeek(durationMin: number): number {
  if (!Number.isFinite(durationMin) || durationMin <= 0) return 0;
  return bookingMaxMeetingsPerWeek(durationMin) * durationMin;
}

/** Minutos ocupados por semana no máximo (reunião + buffer). */
export function bookingBusyMinutesPerWeek(durationMin: number): number {
  return bookingMeetingMinutesPerWeek(durationMin) + bookingBufferMinutesPerWeek(durationMin);
}

/** Minutos livres por semana no máximo de reuniões. */
export function bookingFreeMinutesPerWeek(durationMin: number): number {
  return bookingWindowMinutesPerWeek() - bookingBusyMinutesPerWeek(durationMin);
}

/** Ocupação semanal máxima (0–1) para a duração. */
export function bookingOccupancyPerWeek(durationMin: number): number {
  return bookingBusyMinutesPerWeek(durationMin) / bookingWindowMinutesPerWeek();
}

/** Ocupação semanal máxima em percentual arredondado. */
export function bookingOccupancyPercentPerWeek(durationMin: number): number {
  return Math.round(bookingOccupancyPerWeek(durationMin) * 100);
}

/** Minutos livres por dia no máximo de reuniões. */
export function bookingFreeMinutesPerDay(durationMin: number): number {
  return bookingWindowMinutesPerDay() - bookingBusyMinutesPerWeek(durationMin) / bookingBusinessWeekdays().length;
}

/** Minutos ocupados por dia no máximo de reuniões. */
export function bookingBusyMinutesPerDay(durationMin: number): number {
  return bookingBusyMinutesPerWeek(durationMin) / bookingBusinessWeekdays().length;
}

/** Minutos de reunião por dia no máximo. */
export function bookingMeetingMinutesPerDay(durationMin: number): number {
  return bookingMeetingMinutesPerWeek(durationMin) / bookingBusinessWeekdays().length;
}

/** Minutos de buffer por dia no máximo de reuniões. */
export function bookingBufferMinutesPerDay(durationMin: number): number {
  return bookingBufferMinutesPerWeek(durationMin) / bookingBusinessWeekdays().length;
}

/** Ocupação diária no máximo de reuniões (0–1). */
export function bookingOccupancyPerDay(durationMin: number): number {
  return bookingOccupancyPerWeek(durationMin);
}

/** Ocupação percentual diária no máximo de reuniões. */
export function bookingOccupancyPercentPerDay(durationMin: number): number {
  return bookingOccupancyPercentPerWeek(durationMin);
}

/** Percentual livre diário no máximo de reuniões. */
export function bookingFreePercentPerDay(durationMin: number): number {
  return 100 - bookingOccupancyPercentPerDay(durationMin);
}

/** Percentual livre semanal no máximo de reuniões. */
export function bookingFreePercentPerWeek(durationMin: number): number {
  return 100 - bookingOccupancyPercentPerWeek(durationMin);
}

/** Fração livre diária no máximo de reuniões (0–1). */
export function bookingFreeFractionPerDay(durationMin: number): number {
  return 1 - bookingOccupancyPerDay(durationMin);
}

/** Fração livre semanal no máximo de reuniões (0–1). */
export function bookingFreeFractionPerWeek(durationMin: number): number {
  return 1 - bookingOccupancyPerWeek(durationMin);
}

/** Minutos livres por reunião no máximo diário. */
export function bookingFreeMinutesPerMeeting(durationMin: number): number {
  const max = bookingMaxMeetingsPerDay(durationMin);
  return max > 0 ? bookingFreeMinutesPerDay(durationMin) / max : 0;
}

/** Minutos ocupados por reunião no máximo diário. */
export function bookingBusyMinutesPerMeeting(durationMin: number): number {
  const max = bookingMaxMeetingsPerDay(durationMin);
  return max > 0 ? bookingBusyMinutesPerDay(durationMin) / max : 0;
}

/** Razão buffer/reunião. */
export function bookingBufferRatio(durationMin: number): number {
  return durationMin > 0 ? bookingBufferMinutes() / durationMin : 0;
}

/** Percentual de buffer sobre a reunião. */
export function bookingBufferPercent(durationMin: number): number {
  return Math.round(bookingBufferRatio(durationMin) * 100);
}

/** Fração da reunião no bloco ocupado. */
export function bookingMeetingFractionOfBusy(durationMin: number): number {
  return durationMin > 0 ? durationMin / (durationMin + bookingBufferMinutes()) : 0;
}

/** Percentual da reunião no bloco ocupado. */
export function bookingMeetingPercentOfBusy(durationMin: number): number {
  return Math.round(bookingMeetingFractionOfBusy(durationMin) * 100);
}

/** Fração do buffer no bloco ocupado. */
export function bookingBufferFractionOfBusy(durationMin: number): number {
  return durationMin > 0 ? bookingBufferMinutes() / (durationMin + bookingBufferMinutes()) : 0;
}

/** Percentual do buffer no bloco ocupado. */
export function bookingBufferPercentOfBusy(durationMin: number): number {
  return Math.round(bookingBufferFractionOfBusy(durationMin) * 100);
}

/** Minutos do bloco ocupado (reunião + buffer). */
export function bookingBusyBlockMinutes(durationMin: number): number {
  return durationMin > 0 ? durationMin + bookingBufferMinutes() : 0;
}

/** Horas do bloco ocupado (reunião + buffer). */
export function bookingBusyBlockHours(durationMin: number): number {
  return bookingBusyBlockMinutes(durationMin) / 60;
}

/** Horas de reunião no máximo diário. */
export function bookingMeetingHoursPerDay(durationMin: number): number {
  return bookingMeetingMinutesPerDay(durationMin) / 60;
}

/** Horas de reunião no máximo semanal. */
export function bookingMeetingHoursPerWeek(durationMin: number): number {
  return bookingMeetingMinutesPerWeek(durationMin) / 60;
}

/** Horas ocupadas no máximo diário. */
export function bookingBusyHoursPerDay(durationMin: number): number {
  return bookingBusyMinutesPerDay(durationMin) / 60;
}

/** Horas ocupadas no máximo semanal. */
export function bookingBusyHoursPerWeek(durationMin: number): number {
  return bookingBusyMinutesPerWeek(durationMin) / 60;
}

/** Horas livres no máximo diário. */
export function bookingFreeHoursPerDay(durationMin: number): number {
  return bookingFreeMinutesPerDay(durationMin) / 60;
}

/** Horas livres no máximo semanal. */
export function bookingFreeHoursPerWeek(durationMin: number): number {
  return bookingFreeMinutesPerWeek(durationMin) / 60;
}

/** Horas de buffer no máximo diário. */
export function bookingBufferHoursPerDay(durationMin: number): number {
  return bookingBufferMinutesPerDay(durationMin) / 60;
}

/** Horas de buffer no máximo semanal. */
export function bookingBufferHoursPerWeek(durationMin: number): number {
  return bookingBufferMinutesPerWeek(durationMin) / 60;
}

/** Horas de janela por dia. */
export function bookingWindowHoursPerDayLabel(): string {
  return `${bookingWindowHoursPerDay()}h`;
}

/** Rótulo de horas de janela por semana. */
export function bookingWindowHoursPerWeekLabel(): string {
  return `${bookingWindowHoursPerWeek()}h`;
}

/** Rótulo de minutos de janela por dia. */
export function bookingWindowMinutesPerDayLabel(): string {
  return `${bookingWindowMinutesPerDay()}min`;
}

/** Rótulo de minutos de janela por semana. */
export function bookingWindowMinutesPerWeekLabel(): string {
  return `${bookingWindowMinutesPerWeek()}min`;
}

/** Rótulo do buffer. */
export function bookingBufferLabel(): string {
  return `${bookingBufferMinutes()}min`;
}

/** Rótulo do passo da grade. */
export function bookingSlotStepLabel(): string {
  return `${bookingSlotStepMinutes()}min`;
}

/** Rótulo da antecedência mínima. */
export function bookingMinLeadLabel(): string {
  return `${bookingLeadBounds().minHours}h`;
}

/** Rótulo da antecedência máxima. */
export function bookingMaxLeadLabel(): string {
  return `${bookingLeadBounds().maxDays}d`;
}

/** Rótulo dos offsets de lembrete. */
export function bookingReminderOffsetsLabel(): string {
  return bookingReminderOffsetsHours().map((h) => `${h}h`).join('+');
}

/** Rótulo das janelas do dia. */
export function bookingWindowLabelsJoined(): string {
  return bookingWindowLabels().join(' e ');
}

/** Rótulo dos dias úteis. */
export function bookingBusinessWeekdaysLabel(): string {
  return 'seg–sex';
}

/** Resumo textual da agenda. */
export function bookingScheduleSummaryLabel(): string {
  return `${bookingBusinessWeekdaysLabel()} ${bookingWindowLabelsJoined()}`;
}

/** Resumo com fuso. */
export function bookingScheduleTimezoneLabel(): string {
  return `${bookingScheduleSummaryLabel()} (${bookingTimezone()})`;
}

/** Resumo com buffer. */
export function bookingScheduleBufferLabel(): string {
  return `${bookingScheduleSummaryLabel()} + buffer ${bookingBufferLabel()}`;
}

/** Resumo com lembretes. */
export function bookingScheduleReminderLabel(): string {
  return `${bookingScheduleSummaryLabel()} · lembretes ${bookingReminderOffsetsLabel()}`;
}

/** Resumo com antecedência. */
export function bookingScheduleLeadLabel(): string {
  return `${bookingScheduleSummaryLabel()} · antecedência ${bookingMinLeadLabel()}–${bookingMaxLeadLabel()}`;
}

/** Resumo completo da agenda. */
export function bookingScheduleFullLabel(): string {
  return `${bookingScheduleTimezoneLabel()} · buffer ${bookingBufferLabel()} · lembretes ${bookingReminderOffsetsLabel()}`;
}

/** Quantidade de janelas por dia. */
export function bookingWindowCountPerDay(): number {
  return bookingWindowLabels().length;
}

/** Janelas por semana. */
export function bookingWindowCountPerWeek(): number {
  return bookingWindowCountPerDay() * bookingBusinessWeekdays().length;
}

/** Minutos da janela da manhã. */
export function bookingMorningWindowMinutes(): number {
  return bookingGridTimesByWindow(30)[0].length * bookingSlotStepMinutes();
}

/** Minutos da janela da tarde. */
export function bookingAfternoonWindowMinutes(): number {
  return bookingGridTimesByWindow(30)[1].length * bookingSlotStepMinutes();
}

/** Horas da janela da manhã. */
export function bookingMorningWindowHours(): number {
  return bookingMorningWindowMinutes() / 60;
}

/** Horas da janela da tarde. */
export function bookingAfternoonWindowHours(): number {
  return bookingAfternoonWindowMinutes() / 60;
}

/** Diferença tarde menos manhã em minutos. */
export function bookingAfternoonMinusMorningMinutes(): number {
  return bookingAfternoonWindowMinutes() - bookingMorningWindowMinutes();
}

/** Fração da manhã no dia. */
export function bookingMorningFractionOfDay(): number {
  return bookingMorningWindowMinutes() / bookingWindowMinutesPerDay();
}

/** Fração da tarde no dia. */
export function bookingAfternoonFractionOfDay(): number {
  return bookingAfternoonWindowMinutes() / bookingWindowMinutesPerDay();
}

/** Percentual da manhã no dia. */
export function bookingMorningPercentOfDay(): number {
  return Math.round(bookingMorningFractionOfDay() * 100);
}

/** Percentual da tarde no dia. */
export function bookingAfternoonPercentOfDay(): number {
  return Math.round(bookingAfternoonFractionOfDay() * 100);
}

/** Slots da manhã para duração. */
export function bookingMorningGridCount(durationMin: number): number {
  return bookingGridTimesByWindow(durationMin)[0]?.length ?? 0;
}

/** Slots da tarde para duração. */
export function bookingAfternoonGridCount(durationMin: number): number {
  return bookingGridTimesByWindow(durationMin)[1]?.length ?? 0;
}

/** Slots da manhã por semana. */
export function bookingMorningGridCountPerWeek(durationMin: number): number {
  return bookingMorningGridCount(durationMin) * bookingBusinessWeekdays().length;
}

/** Slots da tarde por semana. */
export function bookingAfternoonGridCountPerWeek(durationMin: number): number {
  return bookingAfternoonGridCount(durationMin) * bookingBusinessWeekdays().length;
}

/** Primeiro slot da manhã. */
export function bookingMorningFirstGridTime(durationMin: number): string | null {
  return bookingGridTimesByWindow(durationMin)[0]?.[0] ?? null;
}

/** Último slot da manhã. */
export function bookingMorningLastGridTime(durationMin: number): string | null {
  const times = bookingGridTimesByWindow(durationMin)[0];
  return times?.[times.length - 1] ?? null;
}

/** Primeiro slot da tarde. */
export function bookingAfternoonFirstGridTime(durationMin: number): string | null {
  return bookingGridTimesByWindow(durationMin)[1]?.[0] ?? null;
}

/** Último slot da tarde. */
export function bookingAfternoonLastGridTime(durationMin: number): string | null {
  const times = bookingGridTimesByWindow(durationMin)[1];
  return times?.[times.length - 1] ?? null;
}

/** Limites da manhã. */
export function bookingMorningGridBounds(durationMin: number): { first: string; last: string } | null {
  const first = bookingMorningFirstGridTime(durationMin);
  const last = bookingMorningLastGridTime(durationMin);
  return first && last ? { first, last } : null;
}

/** Limites da tarde. */
export function bookingAfternoonGridBounds(durationMin: number): { first: string; last: string } | null {
  const first = bookingAfternoonFirstGridTime(durationMin);
  const last = bookingAfternoonLastGridTime(durationMin);
  return first && last ? { first, last } : null;
}

/** Limites por janela. */
export function bookingGridBoundsByWindow(durationMin: number): Array<{ first: string; last: string } | null> {
  return [bookingMorningGridBounds(durationMin), bookingAfternoonGridBounds(durationMin)];
}

/** Rótulo dos limites da manhã. */
export function bookingMorningGridBoundsLabel(durationMin: number): string | null {
  const bounds = bookingMorningGridBounds(durationMin);
  return bounds ? `${bounds.first}–${bounds.last}` : null;
}

/** Rótulo dos limites da tarde. */
export function bookingAfternoonGridBoundsLabel(durationMin: number): string | null {
  const bounds = bookingAfternoonGridBounds(durationMin);
  return bounds ? `${bounds.first}–${bounds.last}` : null;
}

/** Rótulos dos limites por janela. */
export function bookingGridBoundsLabels(durationMin: number): Array<string | null> {
  return [bookingMorningGridBoundsLabel(durationMin), bookingAfternoonGridBoundsLabel(durationMin)];
}

/** Rótulos dos limites unidos. */
export function bookingGridBoundsLabelsJoined(durationMin: number): string {
  return bookingGridBoundsLabels(durationMin).filter(Boolean).join(' e ');
}

/** Resumo dos slots. */
export function bookingGridSummaryLabel(durationMin: number): string {
  return `slots ${bookingGridBoundsLabelsJoined(durationMin)}`;
}

/** Resumo dos slots com contagem. */
export function bookingGridCountSummaryLabel(durationMin: number): string {
  return `${bookingGridCount(durationMin)} slots/dia`;
}

/** Resumo slots por semana. */
export function bookingGridCountPerWeekSummaryLabel(durationMin: number): string {
  return `${bookingGridCountPerWeek(durationMin)} slots/semana`;
}

/** Resumo reuniões por dia. */
export function bookingMaxMeetingsPerDaySummaryLabel(durationMin: number): string {
  return `${bookingMaxMeetingsPerDay(durationMin)} reuniões/dia`;
}

/** Resumo reuniões por semana. */
export function bookingMaxMeetingsPerWeekSummaryLabel(durationMin: number): string {
  return `${bookingMaxMeetingsPerWeek(durationMin)} reuniões/semana`;
}

/** Resumo capacidade dia. */
export function bookingCapacityPerDaySummaryLabel(durationMin: number): string {
  return `${bookingGridCountSummaryLabel(durationMin)} · ${bookingMaxMeetingsPerDaySummaryLabel(durationMin)}`;
}

/** Resumo capacidade semana. */
export function bookingCapacityPerWeekSummaryLabel(durationMin: number): string {
  return `${bookingGridCountPerWeekSummaryLabel(durationMin)} · ${bookingMaxMeetingsPerWeekSummaryLabel(durationMin)}`;
}

/** Resumo capacidade completo. */
export function bookingCapacitySummaryLabel(durationMin: number): string {
  return `${bookingCapacityPerDaySummaryLabel(durationMin)} · ${bookingCapacityPerWeekSummaryLabel(durationMin)}`;
}

/** Resumo ocupação dia. */
export function bookingOccupancyPerDaySummaryLabel(durationMin: number): string {
  return `ocupação ${bookingOccupancyPercentPerDay(durationMin)}%/dia`;
}

/** Resumo ocupação semana. */
export function bookingOccupancyPerWeekSummaryLabel(durationMin: number): string {
  return `ocupação ${bookingOccupancyPercentPerWeek(durationMin)}%/semana`;
}

/** Resumo livre dia. */
export function bookingFreePerDaySummaryLabel(durationMin: number): string {
  return `livre ${bookingFreePercentPerDay(durationMin)}%/dia`;
}

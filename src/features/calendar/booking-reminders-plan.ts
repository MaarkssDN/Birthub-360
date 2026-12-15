import type {
  BookingReminderDryRunAppointment,
  BookingReminderDryRunConfig,
} from './booking-reminders-dryrun.js';

/**
 * Plano persistível de lembretes do booking — contrato puro (Otto 45).
 *
 * Fecha a lacuna declarada em `booking-reminders.ts`/`-dryrun.ts`: o plano
 * que SERIA persistido, sem schema novo, sem fila e sem envio. A persistência
 * real (tabela/migration/fila) é fatia dos donos (Pietro/Vera/Pina); aqui
 * ficam o modelo, as transições de estado e a porta `BookingReminderPlanStore`
 * que um adaptador futuro implementa — mais um store em memória só para
 * dry-run/teste, que não sobrevive ao processo e não é fonte da verdade.
 *
 * Regras:
 * - chave idempotente inclui o início da reunião
 *   (`booking-reminder:<bookingId>:<offset>h:<meetingStartISO>`): reagendar
 *   gera chaves novas e invalida as antigas, sem colidir com um disparo
 *   simulado do horário velho (a chave do dry-run, sem início, colidiria);
 * - estados: `planned` → `simulated_sent` (terminal) ou `invalidated`
 *   (reagendamento/cancelamento); `suppressed` guarda o motivo
 *   (status não confirmado/opt-out) e também é invalidado ao reagendar;
 *   `simulated_sent` nunca é invalidado nem re-disparado;
 * - reconciliar o mesmo agendamento duas vezes não cria nem invalida nada
 *   (idempotência de reprocessamento);
 * - quiet hours NÃO suprimem no plano: adiam o disparo na seleção dry-run,
 *   o plano continua `planned`;
 * - nenhum PII: só id interno do agendamento, canal, offset e horários.
 */

export type BookingReminderPlanStatus = 'planned' | 'suppressed' | 'simulated_sent' | 'invalidated';

export type BookingReminderPlanSuppressionReason = 'status_not_confirmed' | 'opt_out';

export interface BookingReminderPlanEntry {
  dedupKey: string;
  bookingId: string;
  channel: 'email';
  offsetHours: number;
  sendAt: string;
  meetingStart: string;
  status: BookingReminderPlanStatus;
  suppressionReason?: BookingReminderPlanSuppressionReason;
  /** Sempre true nesta fatia: nada é enviado. */
  simulated: true;
}

const DEFAULT_OFFSETS_HOURS = [24, 1] as const;

function normalizeOffsets(offsets: readonly number[] | undefined): number[] {
  const raw = offsets ?? DEFAULT_OFFSETS_HOURS;
  return [...new Set(raw.filter((value) => Number.isFinite(value) && value > 0))].sort(
    (a, b) => b - a,
  );
}

export function bookingReminderPlanKey(
  bookingId: string,
  offsetHours: number,
  meetingStart: Date,
): string {
  return `booking-reminder:${bookingId}:${offsetHours}h:${meetingStart.toISOString()}`;
}

/** Plano inicial de um agendamento: um registro por janela configurada. */
export function buildBookingReminderPlan(
  appointment: BookingReminderDryRunAppointment,
  config?: BookingReminderDryRunConfig,
): BookingReminderPlanEntry[] {
  const suppressionReason: BookingReminderPlanSuppressionReason | undefined =
    appointment.status !== 'confirmed'
      ? 'status_not_confirmed'
      : appointment.optOut
        ? 'opt_out'
        : undefined;
  return normalizeOffsets(config?.offsetsHours).map((offsetHours) => ({
    dedupKey: bookingReminderPlanKey(appointment.bookingId, offsetHours, appointment.start),
    bookingId: appointment.bookingId,
    channel: 'email' as const,
    offsetHours,
    sendAt: new Date(appointment.start.getTime() - offsetHours * 60 * 60_000).toISOString(),
    meetingStart: appointment.start.toISOString(),
    status: suppressionReason ? ('suppressed' as const) : ('planned' as const),
    ...(suppressionReason ? { suppressionReason } : {}),
    simulated: true as const,
  }));
}

export interface BookingReminderPlanReconciliation {
  entries: BookingReminderPlanEntry[];
  createdKeys: string[];
  invalidatedKeys: string[];
  unchangedKeys: string[];
}

/**
 * Reconcilia o plano persistido com o estado atual do agendamento.
 * Reagendar (início mudou) invalida `planned`/`suppressed` do horário velho
 * e cria o plano do novo; cancelar/opt-out suprime as janelas vigentes;
 * repetir a mesma reconciliação é no-op. `simulated_sent` é terminal:
 * preservado como histórico, nunca invalidado nem recriado.
 */
export function reconcileBookingReminderPlan(
  previous: readonly BookingReminderPlanEntry[],
  appointment: BookingReminderDryRunAppointment,
  config?: BookingReminderDryRunConfig,
): BookingReminderPlanReconciliation {
  const desired = buildBookingReminderPlan(appointment, config);
  const desiredByKey = new Map(desired.map((entry) => [entry.dedupKey, entry]));
  const previousByKey = new Map(previous.map((entry) => [entry.dedupKey, entry]));
  const createdKeys: string[] = [];
  const invalidatedKeys: string[] = [];
  const unchangedKeys: string[] = [];
  const entries: BookingReminderPlanEntry[] = [];

  for (const entry of previous) {
    if (entry.bookingId !== appointment.bookingId || entry.status === 'invalidated') {
      entries.push(entry);
      continue;
    }
    const next = desiredByKey.get(entry.dedupKey);
    if (!next) {
      // Janela/horário que não existe mais no plano desejado (reagendou).
      if (entry.status === 'simulated_sent') {
        entries.push(entry);
        unchangedKeys.push(entry.dedupKey);
      } else {
        const { suppressionReason: _dropped, ...rest } = entry;
        entries.push({ ...rest, status: 'invalidated' });
        invalidatedKeys.push(entry.dedupKey);
      }
      continue;
    }
    if (entry.status === 'simulated_sent' || entry.status === next.status) {
      entries.push(entry);
      unchangedKeys.push(entry.dedupKey);
    } else {
      // Mesmo horário, elegibilidade mudou (confirmou/cancelou/opt-out).
      entries.push(next);
      unchangedKeys.push(entry.dedupKey);
    }
  }

  for (const entry of desired) {
    if (!previousByKey.has(entry.dedupKey)) {
      entries.push(entry);
      createdKeys.push(entry.dedupKey);
    }
  }

  return { entries, createdKeys, invalidatedKeys, unchangedKeys };
}

/**
 * Marca disparo simulado: só `planned` transiciona; repetir a mesma chave
 * é no-op e `suppressed`/`invalidated` nunca disparam.
 */
export function markBookingReminderPlanSimulatedSent(
  entries: readonly BookingReminderPlanEntry[],
  dedupKeys: ReadonlySet<string>,
): BookingReminderPlanEntry[] {
  return entries.map((entry) =>
    entry.status === 'planned' && dedupKeys.has(entry.dedupKey)
      ? { ...entry, status: 'simulated_sent' as const }
      : entry,
  );
}

/** Porta de persistência do plano; adaptador real é fatia dos donos. */
export interface BookingReminderPlanStore {
  load(bookingId: string): Promise<BookingReminderPlanEntry[]>;
  save(entries: readonly BookingReminderPlanEntry[]): Promise<void>;
}

/**
 * Store em memória para dry-run/teste: upsert idempotente por chave.
 * Não sobrevive ao processo — não é persistência de produção.
 */
export class InMemoryBookingReminderPlanStore implements BookingReminderPlanStore {
  private readonly byKey = new Map<string, BookingReminderPlanEntry>();

  async load(bookingId: string): Promise<BookingReminderPlanEntry[]> {
    return [...this.byKey.values()]
      .filter((entry) => entry.bookingId === bookingId)
      .sort((a, b) => a.sendAt.localeCompare(b.sendAt) || a.dedupKey.localeCompare(b.dedupKey));
  }

  async save(entries: readonly BookingReminderPlanEntry[]): Promise<void> {
    for (const entry of entries) this.byKey.set(entry.dedupKey, entry);
  }
}

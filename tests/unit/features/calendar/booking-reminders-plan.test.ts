import { describe, expect, it } from 'vitest';
import {
  bookingReminderPlanKey,
  buildBookingReminderPlan,
  InMemoryBookingReminderPlanStore,
  markBookingReminderPlanSimulatedSent,
  reconcileBookingReminderPlan,
} from '@/features/calendar/booking-reminders-plan';

const start = new Date('2026-12-20T15:00:00.000Z');
const confirmed = { bookingId: 'bk-1', start, status: 'confirmed' as const };

describe('booking reminders plan (Otto 45, dry-run)', () => {
  it('plano inicial: janelas 24h/1h planejadas, chave com início, sem PII', () => {
    const plan = buildBookingReminderPlan(confirmed);
    expect(plan.map((e) => [e.offsetHours, e.status])).toEqual([
      [24, 'planned'],
      [1, 'planned'],
    ]);
    expect(plan[0].dedupKey).toBe(bookingReminderPlanKey('bk-1', 24, start));
    expect(plan[0].sendAt).toBe('2026-12-19T15:00:00.000Z');
    expect(plan[1].sendAt).toBe('2026-12-20T14:00:00.000Z');
    expect(plan.every((e) => e.simulated)).toBe(true);
    expect(JSON.stringify(plan)).not.toMatch(/@|recipient|emailAddress/);
  });

  it('cancelado e opt-out nascem suprimidos com motivo', () => {
    expect(
      buildBookingReminderPlan({ ...confirmed, status: 'cancelled' }).map((e) => [
        e.status,
        e.suppressionReason,
      ]),
    ).toEqual([
      ['suppressed', 'status_not_confirmed'],
      ['suppressed', 'status_not_confirmed'],
    ]);
    expect(buildBookingReminderPlan({ ...confirmed, optOut: true })[0].suppressionReason).toBe(
      'opt_out',
    );
  });

  it('reconciliar o mesmo agendamento é no-op idempotente', () => {
    const plan = buildBookingReminderPlan(confirmed);
    const again = reconcileBookingReminderPlan(plan, confirmed);
    expect(again.createdKeys).toEqual([]);
    expect(again.invalidatedKeys).toEqual([]);
    expect(again.entries).toEqual(plan);
  });

  it('reagendar invalida o plano velho e cria chaves novas', () => {
    const plan = buildBookingReminderPlan(confirmed);
    const moved = { ...confirmed, start: new Date('2026-12-21T15:00:00.000Z') };
    const result = reconcileBookingReminderPlan(plan, moved);
    expect(result.invalidatedKeys).toEqual(plan.map((e) => e.dedupKey));
    expect(result.createdKeys).toHaveLength(2);
    expect(result.entries.filter((e) => e.status === 'planned')).toHaveLength(2);
    expect(
      result.entries.filter((e) => e.status === 'invalidated').every((e) => !e.suppressionReason),
    ).toBe(true);
    // Repetir a reconciliação do novo horário não invalida de novo.
    const again = reconcileBookingReminderPlan(result.entries, moved);
    expect(again.createdKeys).toEqual([]);
    expect(again.invalidatedKeys).toEqual([]);
  });

  it('disparo simulado é terminal: não re-dispara nem invalida ao reagendar', () => {
    const plan = buildBookingReminderPlan(confirmed);
    const sent = markBookingReminderPlanSimulatedSent(plan, new Set([plan[0].dedupKey]));
    expect(sent[0].status).toBe('simulated_sent');
    expect(markBookingReminderPlanSimulatedSent(sent, new Set([plan[0].dedupKey]))).toEqual(sent);
    const moved = { ...confirmed, start: new Date('2026-12-21T15:00:00.000Z') };
    const result = reconcileBookingReminderPlan(sent, moved);
    expect(result.entries.find((e) => e.dedupKey === plan[0].dedupKey)?.status).toBe(
      'simulated_sent',
    );
    expect(result.invalidatedKeys).toEqual([plan[1].dedupKey]);
  });

  it('suprimido/invalidado nunca marca disparo; cancelar suprime vigente', () => {
    const suppressed = buildBookingReminderPlan({ ...confirmed, optOut: true });
    expect(
      markBookingReminderPlanSimulatedSent(suppressed, new Set(suppressed.map((e) => e.dedupKey))),
    ).toEqual(suppressed);
    const plan = buildBookingReminderPlan(confirmed);
    const cancelled = reconcileBookingReminderPlan(plan, { ...confirmed, status: 'cancelled' });
    expect(cancelled.entries.every((e) => e.status === 'suppressed')).toBe(true);
    expect(cancelled.createdKeys).toEqual([]);
  });

  it('store em memória: upsert idempotente por chave, load ordenado por booking', async () => {
    const store = new InMemoryBookingReminderPlanStore();
    const plan = buildBookingReminderPlan(confirmed);
    await store.save(plan);
    await store.save(plan);
    const loaded = await store.load('bk-1');
    expect(loaded).toHaveLength(2);
    expect(loaded[0].offsetHours).toBe(24);
    expect(await store.load('outro')).toEqual([]);
  });
});

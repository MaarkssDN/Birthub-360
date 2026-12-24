import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';

/** FIX-TAREFAS-AGENDAS-2-20261215: recorrência materializada por data civil. */
describe('expandRecurrenceDates', () => {
  it('semanal atravessa fim de mês mantendo o dia civil', () => {
    expect(
      expandRecurrenceDates('2026-12-28', { frequency: 'weekly', interval: 1, count: 3 }),
    ).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
  });

  it('mensal com clamp: 31/01 -> 28/02 -> 31/03', () => {
    expect(
      expandRecurrenceDates('2027-01-31', { frequency: 'monthly', interval: 1, count: 3 }),
    ).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('data inicial inexistente é rejeitada, sem deslocar as ocorrências', () => {
    // Antes: 2026-02-30 diária/semanal virava 02/03 e mensal virava 28/02,
    // gravando a série em dias diferentes do pedido sem avisar.
    for (const frequency of ['daily', 'weekly', 'monthly'] as const) {
      expect(() =>
        expandRecurrenceDates('2026-02-30', { frequency, interval: 1, count: 3 }),
      ).toThrow(/inexistente/);
    }
    expect(() =>
      expandRecurrenceDates('2026-13-01', { frequency: 'weekly', interval: 1, count: 2 }),
    ).toThrow(/inexistente/);
  });

  it('diária com intervalo e teto de 52 ocorrências', () => {
    expect(
      expandRecurrenceDates('2026-12-15', { frequency: 'daily', interval: 2, count: 3 }),
    ).toEqual(['2026-12-15', '2026-12-17', '2026-12-19']);
    expect(() =>
      expandRecurrenceDates('2026-12-15', { frequency: 'daily', interval: 1, count: 53 }),
    ).toThrow(/52/);
  });
});

describe('ActivityUseCases.createActivity com recorrência', () => {
  it('materializa cada ocorrência com o mesmo horário de parede', async () => {
    const createWithTimeline = vi
      .fn()
      .mockImplementation(async (_org: string, data: { date: string }) => ({
        id: `act-${data.date}`,
        date: data.date,
      }));
    const useCases = new ActivityUseCases({ createWithTimeline } as never);

    const result = await useCases.createActivity('org-1', {
      type: 'Ligação',
      owner: 'Maria',
      date: '2026-12-21',
      time: '09:30',
      status: 'Pendente',
      leadId: 'lead-1',
      recurrence: { frequency: 'weekly', interval: 1, count: 3 },
    });

    expect(createWithTimeline).toHaveBeenCalledTimes(3);
    expect(createWithTimeline.mock.calls.map((c) => c[1].date)).toEqual([
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
    ]);
    expect(createWithTimeline.mock.calls.every((c) => c[1].time === '09:30')).toBe(true);
    expect(createWithTimeline.mock.calls.every((c) => !('recurrence' in c[1]))).toBe(true);
    expect(result).toMatchObject({ recurrenceOccurrences: 3 });
  });

  it('data inicial inexistente rejeita antes de gravar qualquer ocorrência', async () => {
    const createWithTimeline = vi.fn();
    const useCases = new ActivityUseCases({ createWithTimeline } as never);

    await expect(
      useCases.createActivity('org-1', {
        type: 'Ligação',
        owner: 'Maria',
        date: '2026-02-30',
        time: '09:30',
        status: 'Pendente',
        leadId: 'lead-1',
        recurrence: { frequency: 'weekly', interval: 1, count: 3 },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(createWithTimeline).not.toHaveBeenCalled();
  });
});

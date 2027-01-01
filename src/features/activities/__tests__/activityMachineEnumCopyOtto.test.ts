import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';

/**
 * FIX-AGENDA-44: enums máquina fora da rota (chamador interno/IA direto no
 * use case/domínio) com artefato de cópia. A rota já limpa snooze/recorrência
 * (FIX-AGENDA-35), mas `snoozeActivity('２ｈ')` virava 400 falso e
 * `expandRecurrenceDates` com frequency 'ｗｅｅｋｌｙ' — ou qualquer
 * desconhecida — caía em silêncio no passo diário, gravando a série em dias
 * diferentes do pedido.
 */
describe('FIX-AGENDA-44 enums máquina de cópia fora da rota', () => {
  it('snooze com duração fullwidth/invisível adia; só-invisível/desconhecida é 400 sem gravar', async () => {
    const updateWithTimeline = vi.fn().mockResolvedValue({ id: 'act-1' });
    const useCases = new ActivityUseCases({
      findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Pendente' }),
      updateWithTimeline,
    } as never);

    await useCases.snoozeActivity('org-1', 'act-1', 'ｔｏｍｏｒｒｏｗ\ufeff' as never);
    expect(updateWithTimeline).toHaveBeenCalledTimes(1);
    expect(updateWithTimeline.mock.calls[0][2]).toMatchObject({
      time: '09:00',
      status: 'Pendente',
    });

    for (const duration of ['\u200b\ufeff', 'next_year']) {
      await expect(useCases.snoozeActivity('org-1', 'act-1', duration as never)).rejects.toThrow(
        /Duração de snooze inválida/,
      );
    }
    expect(updateWithTimeline).toHaveBeenCalledTimes(1);
  });

  it('recorrência com frequency fullwidth/invisível expande no passo certo; desconhecida rejeita', () => {
    expect(
      expandRecurrenceDates('2026-12-28', {
        frequency: 'ｗｅｅｋｌｙ\u200b' as never,
        interval: 1,
        count: 3,
      }),
    ).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
    expect(
      expandRecurrenceDates('2027-01-31', {
        frequency: 'monthly\ufeff' as never,
        interval: 1,
        count: 3,
      }),
    ).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);

    for (const frequency of ['\u200b\ufeff', 'yearly']) {
      expect(() =>
        expandRecurrenceDates('2026-12-28', {
          frequency: frequency as never,
          interval: 1,
          count: 3,
        }),
      ).toThrow(/Frequência de recorrência inválida/);
    }
  });
});

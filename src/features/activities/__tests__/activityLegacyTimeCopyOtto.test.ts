import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { isActivityOverdue } from '../domain/activityFormDate.js';

/**
 * FIX-AGENDA-39: `time` legado/importado com artefato de cópia
 * (fullwidth/invisível) é horário real — leitura de lembretes/iCal e
 * vencida não pode tratá-lo como ausente/inválido.
 */
function makeUseCases(activities: unknown[]) {
  const repo = { findRange: vi.fn().mockResolvedValue(activities) };
  return new ActivityUseCases(repo as never);
}

describe('time legado de cópia (lembretes/iCal/vencida)', () => {
  it('lembrete com time fullwidth/invisível vence no horário real, não 23:59', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z'));
    try {
      const base = { status: 'Pendente', type: 'Ligação', owner: 'Maria' };
      const useCases = makeUseCases([
        { ...base, id: 'fullwidth', time: '１４:３０', date: new Date('2026-12-16T03:00:00Z') },
        { ...base, id: 'invisivel', time: '13:00\u200b', date: new Date('2026-12-16T03:00:00Z') },
      ]);
      const reminders = await useCases.findDueReminders('org-1', 'Maria', 24);
      // 13:00/14:30 em São Paulo = 16:00Z/17:30Z.
      expect(reminders.map((r) => [r.activity.id, r.dueAt])).toEqual([
        ['invisivel', '2026-12-16T16:00:00.000Z'],
        ['fullwidth', '2026-12-16T17:30:00.000Z'],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('feed iCal com time fullwidth exporta o horário real, não meia-noite', async () => {
    const useCases = makeUseCases([
      {
        id: 'legada',
        status: 'Pendente',
        type: 'Reunião',
        owner: 'Maria',
        date: new Date('2026-12-20T03:00:00Z'),
        time: '０９:１５',
        observations: '',
      },
    ]);
    const ics = await useCases.generateIcalFeed('org-1', 'Maria');
    // 09:15 em São Paulo = 12:15Z.
    expect(ics).toContain('DTSTART:20261220T121500Z');
  });

  it('vencida hoje com time fullwidth/invisível já passado conta vencida', () => {
    // 2026-12-16T15:00Z = 12:00 em São Paulo.
    const now = new Date('2026-12-16T15:00:00.000Z');
    const base = { date: new Date('2026-12-16T03:00:00Z'), status: 'Pendente' };
    expect(isActivityOverdue({ ...base, time: '１１:００' }, now)).toBe(true);
    expect(isActivityOverdue({ ...base, time: '11:30\ufeff' }, now)).toBe(true);
    expect(isActivityOverdue({ ...base, time: '１３:００' }, now)).toBe(false);
    expect(isActivityOverdue({ ...base, time: '\u200b\ufeff' }, now)).toBe(false);
  });
});

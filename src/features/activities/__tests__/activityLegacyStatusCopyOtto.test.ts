import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { isActivityOverdue } from '../domain/activityFormDate.js';

/**
 * FIX-AGENDA-41: `status` legado/importado com artefato de cópia
 * (fullwidth/invisível) é o status real — snooze, lembretes, iCal e
 * vencida não podem compará-lo cru.
 */
function makeUseCases(overrides: Record<string, unknown> = {}) {
  const repo = {
    findRange: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Pendente' }),
    updateWithTimeline: vi.fn().mockResolvedValue({ id: 'act-1' }),
    ...overrides,
  };
  return { repo, useCases: new ActivityUseCases(repo as never) };
}

describe('status legado de cópia (snooze/lembretes/iCal/vencida)', () => {
  it('snooze de pendente fullwidth/invisível não vira 409 falso', async () => {
    for (const status of ['Ｐｅｎｄｅｎｔｅ', 'Pendente\u200b']) {
      const { repo, useCases } = makeUseCases({
        findById: vi.fn().mockResolvedValue({ id: 'act-1', status }),
      });
      await useCases.snoozeActivity('org-1', 'act-1', 'tomorrow');
      expect(repo.updateWithTimeline).toHaveBeenCalled();
    }
    const { useCases } = makeUseCases({
      findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Ｃｏｎｃｌｕíｄａ' }),
    });
    await expect(useCases.snoozeActivity('org-1', 'act-1', 'tomorrow')).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('lembrete de pendente fullwidth entra; concluída invisível fica fora', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z'));
    try {
      const base = {
        owner: 'Maria',
        type: 'Ligação',
        date: new Date('2026-12-16T03:00:00Z'),
        time: '14:00',
      };
      const { useCases } = makeUseCases({
        findRange: vi.fn().mockResolvedValue([
          { ...base, id: 'pendente', status: 'Ｐｅｎｄｅｎｔｅ' },
          { ...base, id: 'feita', status: 'Concluída\ufeff' },
        ]),
      });
      const reminders = await useCases.findDueReminders('org-1', 'Maria', 24);
      expect(reminders.map((r) => r.activity.id)).toEqual(['pendente']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('iCal exclui cancelada fullwidth e confirma concluída invisível', async () => {
    const base = {
      owner: 'Maria',
      type: 'Reunião',
      date: new Date('2026-12-20T03:00:00Z'),
      time: '10:00',
      observations: '',
    };
    const { useCases } = makeUseCases({
      findRange: vi.fn().mockResolvedValue([
        { ...base, id: 'cancelada', status: 'Ｃａｎｃｅｌａｄａ' },
        { ...base, id: 'feita', status: 'Concluída\u200b' },
      ]),
    });
    const ics = await useCases.generateIcalFeed('org-1', 'Maria');
    expect(ics).not.toContain('UID:cancelada@');
    expect(ics).toContain('UID:feita@');
    expect(ics).toContain('STATUS:CONFIRMED');
  });

  it('vencida com status pendente fullwidth/invisível conta vencida', () => {
    const now = new Date('2026-12-16T15:00:00.000Z');
    const base = { date: new Date('2026-12-15T03:00:00Z'), time: '09:00' };
    expect(isActivityOverdue({ ...base, status: 'Ｐｅｎｄｅｎｔｅ' }, now)).toBe(true);
    expect(isActivityOverdue({ ...base, status: 'Pendente\u200b' }, now)).toBe(true);
    expect(isActivityOverdue({ ...base, status: 'Ｃｏｎｃｌｕíｄａ' }, now)).toBe(false);
  });
});

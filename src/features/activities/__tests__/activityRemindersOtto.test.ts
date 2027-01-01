import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

/** FIX-TAREFAS-AGENDAS-3: lembretes derivados, snooze guard e iCal sem canceladas. */
function makeUseCases(overrides: Record<string, unknown> = {}) {
  const repo = {
    findRange: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Pendente' }),
    updateWithTimeline: vi.fn().mockResolvedValue({ id: 'act-1' }),
    ...overrides,
  };
  return { repo, useCases: new ActivityUseCases(repo as never) };
}

describe('findDueReminders', () => {
  it('retorna vencida e vencendo do próprio owner, ordenadas, sem concluída/alheia/futura', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z')); // 12:00 em São Paulo
    try {
      const base = { owner: 'Maria', status: 'Pendente', type: 'Ligação' };
      const { useCases } = makeUseCases({
        findRange: vi.fn().mockResolvedValue([
          { ...base, id: 'futura', date: new Date('2026-12-20T03:00:00Z'), time: '09:00' },
          { ...base, id: 'hoje', date: new Date('2026-12-16T03:00:00Z'), time: '14:00' },
          { ...base, id: 'vencida', date: new Date('2026-12-15T03:00:00Z'), time: '09:00' },
          {
            ...base,
            id: 'alheia',
            owner: 'João',
            date: new Date('2026-12-16T03:00:00Z'),
            time: '13:00',
          },
          {
            ...base,
            id: 'feita',
            status: 'Concluída',
            date: new Date('2026-12-16T03:00:00Z'),
            time: '13:00',
          },
        ]),
      });

      const reminders = await useCases.findDueReminders('org-1', 'Maria', 24);

      expect(reminders.map((r) => r.activity.id)).toEqual(['vencida', 'hoje']);
      expect(reminders[0].overdue).toBe(true);
      expect(reminders[1].overdue).toBe(false);
      // 14:00 em São Paulo = 17:00Z, 120 min após 12:00 locais.
      expect(reminders[1].dueAt).toBe('2026-12-16T17:00:00.000Z');
      expect(reminders[1].minutesUntilDue).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });

  it('janela fora de 1..168h é 400', async () => {
    const { useCases } = makeUseCases();
    await expect(useCases.findDueReminders('org-1', 'Maria', 999)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe('snoozeActivity guard', () => {
  it('concluída/cancelada não ressuscita: 409 sem gravar', async () => {
    const { repo, useCases } = makeUseCases({
      findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Concluída' }),
    });
    await expect(useCases.snoozeActivity('org-1', 'act-1', 'tomorrow')).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(repo.updateWithTimeline).not.toHaveBeenCalled();
  });

  it('inexistente/cross-tenant é 404', async () => {
    const { useCases } = makeUseCases({ findById: vi.fn().mockResolvedValue(null) });
    await expect(useCases.snoozeActivity('org-1', 'x', 'tomorrow')).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('generateIcalFeed', () => {
  it('exclui cancelada e emite LAST-MODIFIED', async () => {
    const base = {
      owner: 'Maria',
      type: 'Reunião',
      date: new Date('2026-12-20T03:00:00Z'),
      time: '10:00',
      observations: '',
      updatedAt: new Date('2026-12-16T12:00:00Z'),
    };
    const { useCases } = makeUseCases({
      findRange: vi.fn().mockResolvedValue([
        { ...base, id: 'ok', status: 'Pendente' },
        { ...base, id: 'cancelada', status: 'Cancelada' },
      ]),
    });

    const ics = await useCases.generateIcalFeed('org-1', 'Maria');

    expect(ics).toContain('UID:ok@birthhub360.com.br');
    expect(ics).not.toContain('UID:cancelada@');
    expect(ics).toContain('LAST-MODIFIED:20261216T120000Z');
  });
});

describe('updateActivity guard', () => {
  it('recorrência no update é 400 sem gravar (não é descartada em silêncio)', async () => {
    const { repo, useCases } = makeUseCases();
    await expect(
      useCases.updateActivity('org-1', 'act-1', {
        recurrence: { frequency: 'weekly', occurrences: 4 },
      } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.updateWithTimeline).not.toHaveBeenCalled();
  });

  it('update vazio é 400 sem gravar', async () => {
    const { repo, useCases } = makeUseCases();
    await expect(useCases.updateActivity('org-1', 'act-1', {})).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(repo.updateWithTimeline).not.toHaveBeenCalled();
  });
});

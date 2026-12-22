import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

/** FIX-AGENDA-28: time legado inválido não derruba lembretes nem feed iCal. */
function makeUseCases(activities: unknown[]) {
  const repo = { findRange: vi.fn().mockResolvedValue(activities) };
  return new ActivityUseCases(repo as never);
}

describe('time legado inválido (lembretes/iCal)', () => {
  it('lembrete com time "99:99" vale fim do dia, sem derrubar os demais', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z'));
    try {
      const base = { status: 'Pendente', type: 'Ligação', owner: 'Maria' };
      const useCases = makeUseCases([
        { ...base, id: 'legada', time: '99:99', date: new Date('2026-12-16T03:00:00Z') },
        { ...base, id: 'normal', time: '14:00', date: new Date('2026-12-16T03:00:00Z') },
      ]);
      const reminders = await useCases.findDueReminders('org-1', 'Maria', 24);
      expect(reminders.map((r) => r.activity.id)).toEqual(['normal', 'legada']);
      // 23:59 em São Paulo = 02:59Z do dia seguinte.
      expect(reminders[1].dueAt).toBe('2026-12-17T02:59:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('feed iCal com time "9h" inclui o evento sem horário, sem 400', async () => {
    const useCases = makeUseCases([
      {
        id: 'legada',
        status: 'Pendente',
        type: 'Reunião',
        owner: 'Maria',
        date: new Date('2026-12-20T03:00:00Z'),
        time: '9h',
        observations: '',
      },
    ]);
    const ics = await useCases.generateIcalFeed('org-1', 'Maria');
    expect(ics).toContain('UID:legada@birthhub360.com.br');
    // Sem horário válido = meia-noite civil de 20/12 em São Paulo = 03:00Z.
    expect(ics).toContain('DTSTART:20261220T030000Z');
  });
});

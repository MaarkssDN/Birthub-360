import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

/** FIX-AGENDA-25/26: owner texto livre casa caixa/acento/espaçamento em lembretes e iCal. */
function makeUseCases(activities: unknown[]) {
  const repo = { findRange: vi.fn().mockResolvedValue(activities) };
  return new ActivityUseCases(repo as never);
}

describe('owner normalizado (lembretes/iCal)', () => {
  it('lembrete do dono com grafia divergente não some; alheio segue fora', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z'));
    try {
      const base = { status: 'Pendente', type: 'Ligação', time: '14:00' };
      const useCases = makeUseCases([
        { ...base, id: 'minha', owner: '  JOSE   silva ', date: new Date('2026-12-16T03:00:00Z') },
        { ...base, id: 'alheia', owner: 'Josefa Silva', date: new Date('2026-12-16T03:00:00Z') },
      ]);
      const reminders = await useCases.findDueReminders('org-1', 'José Silva', 24);
      expect(reminders.map((r) => r.activity.id)).toEqual(['minha']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('feed iCal inclui atividade do dono com caixa/acento divergentes', async () => {
    const base = {
      status: 'Pendente',
      type: 'Reunião',
      date: new Date('2026-12-20T03:00:00Z'),
      time: '10:00',
      observations: '',
    };
    const useCases = makeUseCases([
      { ...base, id: 'minha', owner: 'MARIA  souza' },
      { ...base, id: 'alheia', owner: 'Mario Souza' },
    ]);
    const ics = await useCases.generateIcalFeed('org-1', 'Maria Souza');
    expect(ics).toContain('UID:minha@birthhub360.com.br');
    expect(ics).not.toContain('UID:alheia@birthhub360.com.br');
  });

  it('owner só-espaços é 400 em lembretes e iCal, sem vazio silencioso', async () => {
    const useCases = makeUseCases([]);
    await expect(useCases.findDueReminders('org-1', '   ', 24)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.generateIcalFeed('org-1', '   ')).rejects.toMatchObject({
      statusCode: 400,
    });
    // Ausente segue agenda da equipe (não é o caso em branco).
    await expect(useCases.generateIcalFeed('org-1')).resolves.toContain('BEGIN:VCALENDAR');
  });
});

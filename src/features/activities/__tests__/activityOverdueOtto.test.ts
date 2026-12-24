import { describe, expect, it } from 'vitest';
import {
  formatReminderLabel,
  isActivityOverdue,
  addCivilDays,
  summarizeReminders,
  templateTargetCivilDate,
} from '../domain/activityFormDate.js';

/** FIX-TAREFAS-AGENDAS-4: vencida pelo dia civil/horário de parede em São Paulo. */
describe('isActivityOverdue', () => {
  // 16/12/2026 12:00 em São Paulo.
  const now = new Date('2026-12-16T15:00:00.000Z');

  it('ontem pendente está vencida; hoje mais tarde não; hoje mais cedo sim', () => {
    expect(
      isActivityOverdue({ date: '2026-12-15T03:00:00Z', time: '23:00', status: 'Pendente' }, now),
    ).toBe(true);
    expect(
      isActivityOverdue({ date: '2026-12-16T03:00:00Z', time: '14:00', status: 'Pendente' }, now),
    ).toBe(false);
    expect(
      isActivityOverdue({ date: '2026-12-16T03:00:00Z', time: '09:00', status: 'Pendente' }, now),
    ).toBe(true);
  });

  it('sem horário só vence ao virar o dia; concluída nunca está vencida', () => {
    expect(
      isActivityOverdue({ date: '2026-12-16T03:00:00Z', time: null, status: 'Pendente' }, now),
    ).toBe(false);
    expect(
      isActivityOverdue({ date: '2026-12-10T03:00:00Z', time: '09:00', status: 'Concluída' }, now),
    ).toBe(false);
  });
});

describe('formatReminderLabel/summarizeReminders', () => {
  it('rotula vencida, agora e futura em min/h/d', () => {
    expect(formatReminderLabel(-30)).toBe('vencida há 30 min');
    expect(formatReminderLabel(-180)).toBe('vencida há 3 h');
    expect(formatReminderLabel(0)).toBe('vencendo agora');
    expect(formatReminderLabel(45)).toBe('em 45 min');
    expect(formatReminderLabel(2880)).toBe('em 2 d');
  });

  it('resume vencidas e próximas', () => {
    expect(
      summarizeReminders([
        { overdue: true, minutesUntilDue: -10 },
        { overdue: false, minutesUntilDue: 60 },
        { overdue: false, minutesUntilDue: 120 },
      ]),
    ).toEqual({ overdue: 1, upcoming: 2 });
  });
});

describe('addCivilDays/templateTargetCivilDate', () => {
  it('soma dias civis atravessando mês/ano e usa hoje de São Paulo', () => {
    expect(addCivilDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addCivilDays('2026-12-31', 2)).toBe('2027-01-02');
    // 2026-12-16T02:00Z ainda é 15/12 23:00 em São Paulo
    expect(templateTargetCivilDate(1, new Date('2026-12-16T02:00:00Z'))).toBe('2026-12-16');
    expect(templateTargetCivilDate(0, new Date('2026-12-16T12:00:00Z'))).toBe('2026-12-16');
  });
});

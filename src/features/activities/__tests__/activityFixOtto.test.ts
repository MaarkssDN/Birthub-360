import { describe, expect, it, vi } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { assertRealOwner } from '../domain/ownerGuard.js';

/**
 * Regressões FIX-TAREFAS-AGENDAS-20261215 (45 OTTO): fuso do snooze, falso
 * sucesso em duração inválida, teto de range, escape/VALARM do iCal e
 * validação de horário/owner fabricado.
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

describe('activitySchema — horário e owner', () => {
  const base = {
    type: 'Ligação' as const,
    owner: 'Maria',
    date: '2026-12-20',
    status: 'Pendente' as const,
    leadId: 'lead-1',
  };

  it('rejeita time inválido que derrubaria o feed iCal', () => {
    expect(activitySchema.safeParse({ ...base, time: '99:99' }).success).toBe(false);
    expect(activitySchema.safeParse({ ...base, time: '9h00' }).success).toBe(false);
    expect(activitySchema.safeParse({ ...base, time: '09:30' }).success).toBe(true);
  });

  it('rejeita owner fabricado "Vendedor" (fallback antigo do frontend)', () => {
    expect(() => assertRealOwner('Vendedor')).toThrow(/não é um responsável real/);
  });
});

describe('ActivityUseCases.snoozeActivity — fuso do produto', () => {
  it('tomorrow grava dia civil + 09:00 em America/Sao_Paulo, não no fuso do servidor', async () => {
    vi.useFakeTimers();
    // 2026-12-15 23:30 em São Paulo (2026-12-16 02:30 UTC): "amanhã" civil é 16/12.
    vi.setSystemTime(new Date('2026-12-16T02:30:00.000Z'));
    try {
      const { repo, useCases } = makeUseCases();
      await useCases.snoozeActivity('org-1', 'act-1', 'tomorrow');
      const arg = repo.updateWithTimeline.mock.calls[0][2] as { date: Date; time: string };
      expect(arg.time).toBe('09:00');
      // Meia-noite civil de 16/12 em SP = 03:00Z do mesmo dia.
      expect(arg.date.toISOString()).toBe('2026-12-16T03:00:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('duração inválida é 400, nunca sucesso silencioso', async () => {
    const { repo, useCases } = makeUseCases();
    await expect(
      useCases.snoozeActivity('org-1', 'act-1', 'next_year' as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.updateWithTimeline).not.toHaveBeenCalled();
  });
});

describe('ActivityUseCases.findActivitiesRange — teto de janela', () => {
  it('rejeita range maior que 92 dias sem consultar o repositório', async () => {
    const { repo, useCases } = makeUseCases();
    await expect(
      useCases.findActivitiesRange('org-1', '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.findRange).not.toHaveBeenCalled();
  });
});

describe('ActivityUseCases.generateIcalFeed — escape e lembrete', () => {
  it('escapa CRLF/vírgula/ponto-e-vírgula e emite VALARM de 15 min', async () => {
    const activity = {
      id: 'act-1',
      type: 'Reunião',
      owner: 'Maria',
      date: new Date('2026-12-20T03:00:00.000Z'),
      time: '10:00',
      status: 'Pendente',
      observations: 'linha1\r\nBEGIN:VEVENT injetado; com, virgula',
      lead: { company: { tradeName: 'ACME, Inc; Filial' } },
    };
    const { useCases } = makeUseCases({
      findRange: vi.fn().mockResolvedValue([activity]),
    });

    const ics = await useCases.generateIcalFeed('org-1', 'Maria');

    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('ACME\\, Inc\\; Filial');
    // A quebra injetada vira \n literal, não uma nova linha BEGIN:VEVENT solta.
    expect(ics).toContain('linha1\\nBEGIN:VEVENT injetado\\; com\\, virgula');
    expect(ics.split('\r\n').filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
    // 10:00 em São Paulo = 13:00Z.
    expect(ics).toContain('DTSTART:20261220T130000Z');
  });
});

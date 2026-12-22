import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { activitySnoozeSchema } from '../domain/activitySnoozeSchema.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';

/**
 * FIX-AGENDA-35: cópia de PDF/planilha/página traz os campos máquina da
 * escrita (type/status/date/time/recurrence.frequency/snooze duration)
 * em largura total ou com caractere invisível. Owner/leadId já
 * normalizavam (FIX-AGENDA-33) e os filtros da listagem também
 * (FIX-AGENDA-34), mas a escrita rejeitava o valor real copiado:
 * `type: 'Ｔａｒｅｆａ'`, `status: 'Pendente\u200b'`,
 * `date: '２０２６-１２-１９'`, `time: '１４:３０'` viravam 400 falso, e
 * campo só-invisível passava como presente no `date` (min(1)).
 */
const base = {
  type: 'Tarefa',
  owner: 'Maria Silva',
  date: '2026-12-19',
  leadId: 'lead-1',
};

describe('activitySchema — campos máquina com artefato de cópia (FIX-AGENDA-35)', () => {
  it('dobra fullwidth e remove invisível de type/status na criação e no PUT', () => {
    const parsed = activitySchema.parse({
      ...base,
      type: 'Ｅ-ｍａｉｌ',
      status: 'Em\u200b andamento\ufeff',
    });
    expect(parsed.type).toBe('E-mail');
    expect(parsed.status).toBe('Em andamento');
    expect(activityUpdateSchema.parse({ type: 'Ｔａｒｅｆａ' }).type).toBe('Tarefa');
    expect(activityUpdateSchema.parse({ status: 'Cancelada\u200b' }).status).toBe('Cancelada');
  });

  it('normaliza date/time copiados e rejeita só-invisível', () => {
    const parsed = activitySchema.parse({
      ...base,
      date: '２０２６-１２-１９',
      time: '１４:３０',
    });
    expect(parsed.date).toBe('2026-12-19');
    expect(parsed.time).toBe('14:30');
    expect(activitySchema.parse({ ...base, date: '\ufeff2026-12-19\u200b' }).date).toBe(
      '2026-12-19',
    );
    expect(activitySchema.safeParse({ ...base, date: '\u200b\ufeff' }).success).toBe(false);
    expect(activitySchema.safeParse({ ...base, time: '\u200b' }).success).toBe(false);
    expect(activityUpdateSchema.parse({ date: '２０２６-１２-２０' }).date).toBe('2026-12-20');
  });

  it('normaliza recurrence.frequency e snooze duration copiados', () => {
    const parsed = activitySchema.parse({
      ...base,
      recurrence: { frequency: 'ｗｅｅｋｌｙ', interval: 1, count: 4 },
    });
    expect(parsed.recurrence?.frequency).toBe('weekly');
    expect(activitySnoozeSchema.parse({ duration: 'ｔｏｍｏｒｒｏｗ' }).duration).toBe('tomorrow');
    expect(activitySnoozeSchema.parse({ duration: 'next\u200b_week' }).duration).toBe('next_week');
    expect(activitySnoozeSchema.safeParse({ duration: '\u200b\ufeff' }).success).toBe(false);
  });

  it('valor realmente inválido segue rejeitado e default de status intacto', () => {
    expect(activitySchema.safeParse({ ...base, type: 'Outro' }).success).toBe(false);
    expect(activitySchema.safeParse({ ...base, status: 'Feita' }).success).toBe(false);
    expect(activitySchema.safeParse({ ...base, time: '99:99' }).success).toBe(false);
    expect(activitySchema.parse(base).status).toBe('Pendente');
    expect(activityUpdateSchema.parse({})).toEqual({});
  });
});

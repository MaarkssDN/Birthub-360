import { describe, expect, it } from 'vitest';
import {
  formatUtcTaskToClientTimezone,
  normalizeTaskDateToUtcIso,
  wallTimeInZoneToUtcIso,
} from '../calendar.utils.js';

describe('FIX-AGENDA-53 calendar.utils copia fullwidth/invisivel', () => {
  it('wallTime casa data/horario/fuso em variante e horario so-invisivel vale ausente', () => {
    expect(
      wallTimeInZoneToUtcIso(
        '２０２６-１１-２３',
        '１４：３０',
        'Ａｍｅｒｉｃａ／Ｓａｏ_Ｐａｕｌｏ',
      ),
    ).toBe('2026-11-23T17:30:00.000Z');
    expect(wallTimeInZoneToUtcIso('2026-11-23\u200b', '\u200b\ufeff', '\u200b')).toBe(
      '2026-11-23T03:00:00.000Z',
    );
  });

  it('normalize casa ISO em variante e so-invisivel segue erro visivel', () => {
    expect(normalizeTaskDateToUtcIso('２０２６-１１-２０Ｔ１５：００：００-０３：００')).toBe(
      '2026-11-20T18:00:00.000Z',
    );
    expect(() => normalizeTaskDateToUtcIso('\u200b\ufeff')).toThrow(
      'Data de tarefa inválida para normalização UTC.',
    );
  });

  it('format casa ISO/fuso em variante e fuso so-invisivel cai no padrao', () => {
    const formatted = formatUtcTaskToClientTimezone(
      '２０２６-１１-２０Ｔ１８：００：００．０００Ｚ',
      'Ａｍｅｒｉｃａ／Ｓａｏ_Ｐａｕｌｏ\u200b',
    );
    expect(formatted).toContain('15:00');
    expect(formatUtcTaskToClientTimezone('2026-11-20T18:00:00.000Z', '\u200b')).toContain('15:00');
  });

  it('invalido em variante segue recusado', () => {
    expect(() => wallTimeInZoneToUtcIso('２０２６-０２-３０')).toThrow();
    expect(() => wallTimeInZoneToUtcIso('2026-11-23', '２５：００')).toThrow();
    expect(() => wallTimeInZoneToUtcIso('2026-11-23', null, 'Ｍａｒｔｅ／Ｏｌｙｍｐｕｓ')).toThrow(
      'Fuso horário inválido',
    );
  });
});

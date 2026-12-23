import { describe, expect, it } from 'vitest';
import {
  civilDayStartUtc,
  dayKey,
  dayKeyToDate,
  moveToDay,
  validateBookingLinkForm,
} from '../calendar.util.js';

describe('FIX-AGENDA-63 primitivas de dia civil com artefato de cópia', () => {
  it('chave de dia em largura total/invisível casa o dia limpo nas primitivas', () => {
    expect(civilDayStartUtc('２０２６-１２-１６\u200b').toISOString()).toBe(
      '2026-12-16T03:00:00.000Z',
    );
    expect(dayKey(dayKeyToDate('２０２６-１２-１６\ufeff'))).toBe('2026-12-16');
    expect(moveToDay('2026-07-10T03:00:00.000Z', '２０２６-０７-２２\u200b').toISOString()).toBe(
      '2026-07-22T03:00:00.000Z',
    );
  });

  it('chave só-invisível/inválida segue inválida, sem inventar dia', () => {
    expect(Number.isNaN(civilDayStartUtc('\u200b\ufeff').getTime())).toBe(true);
    expect(Number.isNaN(dayKeyToDate('não-é-data').getTime())).toBe(true);
  });

  it('validador do link aceita slug em caixa alta, como o servidor (FIX-AGENDA-62)', () => {
    expect(
      validateBookingLinkForm({ title: 'Demo', slug: 'Joao-VENDAS', durationMin: 30 }),
    ).toBeNull();
    expect(
      validateBookingLinkForm({
        title: 'Demo',
        slug: 'Ｊｏａｏ-ｖｅｎｄａｓ\u200b',
        durationMin: 30,
      }),
    ).toBeNull();
  });

  it('slug inválido real segue recusado no validador', () => {
    expect(
      validateBookingLinkForm({ title: 'Demo', slug: 'Demo_Comercial', durationMin: 30 }),
    ).toMatch(/slug/);
    expect(validateBookingLinkForm({ title: 'Demo', slug: '-demo-', durationMin: 30 })).toMatch(
      /slug/,
    );
    expect(
      validateBookingLinkForm({ title: 'Demo', slug: '\u200b\ufeff', durationMin: 30 }),
    ).toMatch(/slug/);
  });
});

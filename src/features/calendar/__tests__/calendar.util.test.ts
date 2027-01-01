import { describe, expect, it } from 'vitest';
import {
  addMonths,
  bookingSuccessMessage,
  buildMonthGrid,
  civilDayKey,
  civilDayStartUtc,
  dayKey,
  dayKeyToDate,
  groupByDay,
  isSameDay,
  maxBookingDateKey,
  monthGridRange,
  moveToDay,
  validateBookingLinkForm,
  validatePublicBookingForm,
} from '../calendar.util.js';

describe('dayKey', () => {
  it('usa o fuso local e preenche com zero à esquerda', () => {
    expect(dayKey(new Date(2026, 6, 5))).toBe('2026-07-05');
  });

  it('não desloca o dia perto da meia-noite (o bug clássico de usar toISOString)', () => {
    // 23:30 local: com toISOString em fuso negativo isso viraria o dia seguinte.
    expect(dayKey(new Date(2026, 6, 31, 23, 30))).toBe('2026-07-31');
    expect(dayKey(new Date(2026, 6, 1, 0, 15))).toBe('2026-07-01');
  });

  it('faz ida e volta com dayKeyToDate', () => {
    const original = new Date(2026, 11, 25);
    expect(isSameDay(dayKeyToDate(dayKey(original)), original)).toBe(true);
  });
});

describe('addMonths', () => {
  it('avança e retrocede o mês', () => {
    expect(dayKey(addMonths(new Date(2026, 6, 15), 1))).toBe('2026-08-01');
    expect(dayKey(addMonths(new Date(2026, 6, 15), -1))).toBe('2026-06-01');
  });

  it('não pula fevereiro ao sair de um dia 31', () => {
    // O bug seria 31/jan + 1 mês = 03/mar.
    expect(dayKey(addMonths(new Date(2026, 0, 31), 1))).toBe('2026-02-01');
  });

  it('cruza a virada de ano', () => {
    expect(dayKey(addMonths(new Date(2026, 11, 10), 1))).toBe('2027-01-01');
    expect(dayKey(addMonths(new Date(2026, 0, 10), -1))).toBe('2025-12-01');
  });
});

describe('buildMonthGrid', () => {
  it('devolve sempre 42 dias, para a grade não mudar de altura', () => {
    for (const month of [0, 1, 5, 11]) {
      expect(buildMonthGrid(new Date(2026, month, 1))).toHaveLength(42);
    }
  });

  it('começa no domingo', () => {
    expect(buildMonthGrid(new Date(2026, 6, 1))[0].getDay()).toBe(0);
  });

  it('contém todos os dias do mês de referência', () => {
    const grid = buildMonthGrid(new Date(2026, 1, 1)); // fevereiro/2026
    const chaves = new Set(grid.map(dayKey));
    expect(chaves.has('2026-02-01')).toBe(true);
    expect(chaves.has('2026-02-28')).toBe(true);
  });

  it('inclui os dias vizinhos que completam a primeira e a última semana', () => {
    // 01/07/2026 é quarta, então a grade abre no domingo 28/06.
    const grid = buildMonthGrid(new Date(2026, 6, 1));
    expect(dayKey(grid[0])).toBe('2026-06-28');
  });
});

describe('monthGridRange', () => {
  it('cobre a grade inteira e termina no dia seguinte ao último (intervalo aberto)', () => {
    const grid = buildMonthGrid(new Date(2026, 6, 1));
    const { from, to } = monthGridRange(new Date(2026, 6, 1));

    expect(civilDayKey(from)).toBe(dayKey(grid[0]));
    expect(from.toISOString()).toBe(`${dayKey(grid[0])}T03:00:00.000Z`);
    // `to` é exclusivo: o último dia da grade ainda cai dentro do intervalo.
    expect(to.getTime()).toBeGreaterThan(grid[41].getTime());
    expect(Math.round((to.getTime() - from.getTime()) / 86_400_000)).toBe(42);
  });
});

describe('moveToDay', () => {
  it('grava a meia-noite civil de São Paulo do dia alvo, em qualquer fuso do navegador', () => {
    // Atividade de 10/07 (meia-noite SP = 03:00Z) arrastada para 22/07.
    const movida = moveToDay('2026-07-10T03:00:00.000Z', '2026-07-22');
    expect(movida.toISOString()).toBe('2026-07-22T03:00:00.000Z');
    expect(civilDayKey(movida)).toBe('2026-07-22');
  });

  it('atravessa meses e anos', () => {
    expect(moveToDay('2026-12-31T03:00:00.000Z', '2027-01-02').toISOString()).toBe(
      '2027-01-02T03:00:00.000Z',
    );
  });
});

describe('civilDayStartUtc/civilDayKey', () => {
  it('ida e volta no dia civil de São Paulo', () => {
    expect(civilDayStartUtc('2026-12-16').toISOString()).toBe('2026-12-16T03:00:00.000Z');
    expect(civilDayKey(new Date('2026-12-16T03:00:00.000Z'))).toBe('2026-12-16');
    // 02:59Z ainda é 15/12 23:59 em São Paulo.
    expect(civilDayKey(new Date('2026-12-16T02:59:00.000Z'))).toBe('2026-12-15');
  });
});

describe('groupByDay', () => {
  it('agrupa por dia e ordena cronologicamente dentro de cada um', () => {
    const grupos = groupByDay([
      { id: 'b', date: new Date(2026, 6, 10, 16, 0).toISOString() },
      { id: 'a', date: new Date(2026, 6, 10, 9, 0).toISOString() },
      { id: 'c', date: new Date(2026, 6, 11, 8, 0).toISOString() },
    ]);

    expect(grupos.get('2026-07-10')?.map((i) => i.id)).toEqual(['a', 'b']);
    expect(grupos.get('2026-07-11')?.map((i) => i.id)).toEqual(['c']);
    // Meia-noite civil de SP (03:00Z) cai no próprio dia, não no anterior.
    const civil = groupByDay([{ id: 'x', date: '2026-07-10T03:00:00.000Z' }]);
    expect(civil.get('2026-07-10')?.map((i) => i.id)).toEqual(['x']);
  });

  it('devolve mapa vazio para lista vazia', () => {
    expect(groupByDay([]).size).toBe(0);
  });
});

describe('validateBookingLinkForm', () => {
  const valid = { title: 'Demo Comercial', slug: 'demo-comercial', durationMin: 30 };

  it('aceita formulário válido e rejeita slug/título/duração fora do schema do servidor', () => {
    expect(validateBookingLinkForm(valid)).toBeNull();
    expect(validateBookingLinkForm({ ...valid, slug: 'ab' })).toMatch(/slug/);
    expect(validateBookingLinkForm({ ...valid, slug: '-demo-' })).toMatch(/slug/);
    expect(validateBookingLinkForm({ ...valid, slug: 'Demo_Comercial' })).toMatch(/slug/);
    expect(validateBookingLinkForm({ ...valid, title: 'Oi' })).toMatch(/título/);
    expect(validateBookingLinkForm({ ...valid, durationMin: 10 })).toMatch(/duração/);
    expect(validateBookingLinkForm({ ...valid, durationMin: 180 })).toMatch(/duração/);
  });

  it('FIX-AGENDA-54: título/slug copiados em largura total valem na forma limpa; só-invisível não passa', () => {
    expect(
      validateBookingLinkForm({
        title: 'Ｄｅｍｏ\u200b Comercial',
        slug: 'ｄｅｍｏ-ｃｏｍｅｒｃｉａｌ\ufeff',
        durationMin: 30,
      }),
    ).toBeNull();
    expect(validateBookingLinkForm({ ...valid, title: '\u200b\u200c\ufeff' })).toMatch(/título/);
    expect(validateBookingLinkForm({ ...valid, slug: '\u200b\u200c\ufeff' })).toMatch(/slug/);
  });
});

describe('bookingSuccessMessage', () => {
  it('só promete e-mail quando o servidor confirmou o envio', () => {
    expect(bookingSuccessMessage(true)).toMatch(/foi enviado/);
    expect(bookingSuccessMessage(false)).toMatch(/não foi possível enviar/);
    expect(bookingSuccessMessage(undefined)).toMatch(/não foi possível enviar/);
  });
});

describe('validatePublicBookingForm (MIS-045)', () => {
  const valid = {
    name: 'Carlos Mendes',
    email: 'carlos@transportes.com',
    phone: '(11) 99999-8888',
    notes: '',
  };
  // 2026-12-17 é quinta-feira.
  const today = '2026-12-17';

  it('aceita formulário válido em dia útil dentro de 90 dias', () => {
    expect(validatePublicBookingForm(valid, '2026-12-18', today)).toBeNull();
    expect(maxBookingDateKey(today)).toBe('2027-03-17');
    expect(validatePublicBookingForm(valid, '2027-03-17', today)).toBeNull();
  });

  it('rejeita nome/telefone só com espaços ou sem dígitos suficientes', () => {
    expect(validatePublicBookingForm({ ...valid, name: '   ' }, '2026-12-18', today)).toMatch(
      /nome/,
    );
    expect(validatePublicBookingForm({ ...valid, phone: '        ' }, '2026-12-18', today)).toMatch(
      /telefone/,
    );
    expect(validatePublicBookingForm({ ...valid, phone: 'abcdefgh' }, '2026-12-18', today)).toMatch(
      /telefone/,
    );
  });

  it('rejeita e-mail inválido e notas acima de 500 caracteres', () => {
    expect(
      validatePublicBookingForm({ ...valid, email: 'sem-arroba' }, '2026-12-18', today),
    ).toMatch(/e-mail/);
    expect(
      validatePublicBookingForm({ ...valid, notes: 'x'.repeat(501) }, '2026-12-18', today),
    ).toMatch(/500/);
    expect(
      validatePublicBookingForm({ ...valid, notes: 'x'.repeat(500) }, '2026-12-18', today),
    ).toBeNull();
  });

  it('rejeita data vazia, inexistente, passada, fim de semana e além de 90 dias', () => {
    expect(validatePublicBookingForm(valid, '', today)).toMatch(/data válida/);
    expect(validatePublicBookingForm(valid, '2026-02-30', today)).toMatch(/data válida/);
    expect(validatePublicBookingForm(valid, '2026-12-16', today)).toMatch(/passada/);
    expect(validatePublicBookingForm(valid, '2026-12-19', today)).toMatch(/dias úteis/);
    expect(validatePublicBookingForm(valid, '2027-03-18', today)).toMatch(/90 dias/);
  });

  it('FIX-AGENDA-54: nome/e-mail/telefone/data copiados em largura total valem na forma limpa', () => {
    expect(
      validatePublicBookingForm(
        {
          name: 'Ｃａｒｌｏｓ\u200b Mendes',
          email: 'ｃａｒｌｏｓ＠ｔｒａｎｓｐｏｒｔｅｓ．ｃｏｍ',
          phone: '（１１） ９９９９９-８８８８',
          notes: '\u200b'.repeat(501),
        },
        '２０２６-１２-１８',
        today,
      ),
    ).toBeNull();
  });

  it('FIX-AGENDA-54: nome/e-mail/telefone/data só-invisíveis são rejeitados', () => {
    expect(
      validatePublicBookingForm({ ...valid, name: '\u200b\u200c' }, '2026-12-18', today),
    ).toMatch(/nome/);
    expect(
      validatePublicBookingForm({ ...valid, email: '\u200b＠\u200c．\ufeff' }, '2026-12-18', today),
    ).toMatch(/e-mail/);
    expect(
      validatePublicBookingForm({ ...valid, phone: '\u200b'.repeat(11) }, '2026-12-18', today),
    ).toMatch(/telefone/);
    expect(validatePublicBookingForm(valid, '\u200b\u200c\ufeff', today)).toMatch(/data válida/);
  });
});

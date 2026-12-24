import { describe, expect, it } from 'vitest';
import { activitySubject, type CalendarActivity } from '../calendar.api.js';
import {
  calendarTimeLabel,
  cleanCalendarLabel,
  cleanCalendarObservations,
} from '../calendar.util.js';

/**
 * FIX-AGENDA-48: o Calendário mensal ainda comparava/exibia crus os
 * rótulos legados/importados — status fullwidth/invisível perdia a cor e
 * mostrava Concluir/Cancelar de novo no detalhe, horário só-invisível
 * aparecia em branco em vez de "Sem horário", e nome de empresa
 * só-invisível (truthy) vencia o fallback para contato/empresa real
 * (lista e iCal já limpos nas FIX-AGENDA-43/47).
 */
describe('Calendário mensal com artefato de cópia', () => {
  it('status/tipo/responsável legados casam a forma limpa', () => {
    expect(cleanCalendarLabel('Ｃｏｎｃｌｕíｄａ\ufeff')).toBe('Concluída');
    expect(cleanCalendarLabel('Cancelada\u200b')).toBe('Cancelada');
    expect(cleanCalendarLabel('Ｌｉｇａçãｏ')).toBe('Ligação');
    expect(cleanCalendarLabel('Ｍａｒｉａ\u200b Silva')).toBe('Maria Silva');
    expect(cleanCalendarLabel('\u200b\ufeff')).toBe('');
    expect(cleanCalendarLabel(null)).toBe('');
    expect(cleanCalendarLabel(undefined)).toBe('');
  });

  it('horário fullwidth casa a forma limpa e só-invisível vale como ausente', () => {
    expect(calendarTimeLabel('１４：３０')).toBe('14:30');
    expect(calendarTimeLabel('14:30\u200b')).toBe('14:30');
    expect(calendarTimeLabel('\u200b\ufeff')).toBe('Sem horário');
    expect(calendarTimeLabel(null)).toBe('Sem horário');
  });

  it('assunto pula nome só-invisível e limpa o nome real seguinte', () => {
    const base = {
      id: 'a1',
      type: 'Ligação',
      owner: 'Maria Silva',
      date: '2026-12-20T03:00:00.000Z',
      time: '14:30',
      status: 'Pendente',
      observations: null,
      leadId: 'lead1',
    } satisfies Omit<CalendarActivity, 'lead'>;

    expect(
      activitySubject({
        ...base,
        lead: {
          id: 'lead1',
          company: { tradeName: '\u200b\ufeff', legalName: 'Ａｃｍｅ\u200b Ltda' },
          contact: { name: 'Carlos' },
        },
      }),
    ).toBe('Acme Ltda');
    expect(
      activitySubject({
        ...base,
        lead: {
          id: 'lead1',
          company: { tradeName: '\u00ad', legalName: null },
          contact: { name: 'Ｃａｒｌｏｓ\ufeff' },
        },
      }),
    ).toBe('Carlos');
    expect(activitySubject({ ...base, lead: null })).toBe('Lead sem empresa');
  });

  it('observações só-invisíveis somem e texto livre preserva a grafia', () => {
    expect(cleanCalendarObservations('\u200b\ufeff')).toBe('');
    expect(cleanCalendarObservations('Retornar\u200b ＳＥＧＵＮＤＡ')).toBe(
      'Retornar ＳＥＧＵＮＤＡ',
    );
    expect(cleanCalendarObservations(null)).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import {
  type CalendarActivity,
  normalizeCalendarActivitiesSnapshot,
  normalizeCalendarActivityPatch,
} from '../calendar.api.js';
import { calendarActivityDateLabel, groupByDay } from '../calendar.util.js';

/**
 * FIX-AGENDA-56: o snapshot de atividades do Calendário mensal seguia cru
 * além dos rótulos (FIX-AGENDA-48) — data fullwidth/invisível virava
 * Invalid Date e derrubava o agrupamento (Intl lança em data inválida),
 * a mesma atividade nas duas grafias duplicava na grade, id em variante
 * ia cru na URL do update (404 fantasma ao arrastar/concluir) e o detalhe
 * mostrava "Invalid Date".
 */
const base: CalendarActivity = {
  id: 'act-1',
  type: 'Ligação',
  owner: 'Otto',
  date: '2026-07-10T03:00:00.000Z',
  time: '09:00',
  status: 'Pendente',
  observations: null,
  leadId: 'lead-1',
  lead: { id: 'lead-1', company: { tradeName: 'Acme' }, contact: { name: 'Ana' } },
};

describe('snapshot de atividades com artefato de cópia', () => {
  it('normaliza id/data/status/tipo/responsável/lead em variante', () => {
    const [activity] = normalizeCalendarActivitiesSnapshot([
      {
        ...base,
        id: 'ａｃｔ-１\ufeff',
        type: 'Ｌｉｇａçãｏ' as CalendarActivity['type'],
        owner: 'Ｏｔｔｏ\u200b',
        date: '２０２６-０７-１０Ｔ０３:００:００.０００Ｚ',
        time: '０９:００',
        status: 'Ｐｅｎｄｅｎｔｅ' as CalendarActivity['status'],
        observations: '\u200bLigar\ufeff depois',
        leadId: 'ｌｅａｄ-１',
        lead: {
          id: 'ｌｅａｄ-１',
          company: { tradeName: '\u200b', legalName: 'Ａｃｍｅ Ｌｔｄａ' },
          contact: { name: 'Ａｎａ' },
        },
      },
    ]);
    expect(activity.id).toBe('act-1');
    expect(activity.date).toBe('2026-07-10T03:00:00.000Z');
    expect(activity.status).toBe('Pendente');
    expect(activity.owner).toBe('Otto');
    expect(activity.time).toBe('09:00');
    expect(activity.observations).toBe('Ligar depois');
    expect(activity.leadId).toBe('lead-1');
    expect(activity.lead?.company?.tradeName).toBeNull();
    expect(activity.lead?.company?.legalName).toBe('Acme Ltda');
  });

  it('mesma atividade nas duas grafias entra uma vez só; só-invisível vale ausente', () => {
    const list = normalizeCalendarActivitiesSnapshot([
      base,
      { ...base, id: 'ａｃｔ-１\u200b' },
      { ...base, id: 'act-2', time: '\u200b', observations: '\ufeff' },
    ]);
    expect(list.map((a) => a.id)).toEqual(['act-1', 'act-2']);
    expect(list[1].time).toBeNull();
    expect(list[1].observations).toBeNull();
  });

  it('agrupamento não derruba com data em variante nem inválida/só-invisível', () => {
    const groups = groupByDay([
      { id: 'a', date: '２０２６-０７-１０Ｔ１２:００:００.０００Ｚ' },
      { id: 'b', date: '\u200b' },
      { id: 'c', date: 'sem-data' },
    ]);
    expect(groups.get('2026-07-10')?.map((i) => i.id)).toEqual(['a']);
    expect([...groups.values()].flat()).toHaveLength(1);
    expect(calendarActivityDateLabel('２０２６-０７-１０Ｔ０３:００:００.０００Ｚ')).toContain(
      '2026',
    );
    expect(calendarActivityDateLabel('\u200b')).toBe('Data a confirmar');
    expect(calendarActivityDateLabel('sem-data')).toBe('Data a confirmar');
  });

  it('patch do update sai limpo e campo só-invisível não vai', () => {
    expect(
      normalizeCalendarActivityPatch({
        date: '２０２６-０７-１１Ｔ０３:００:００.０００Ｚ',
        status: 'Ｃｏｎｃｌｕíｄａ' as CalendarActivity['status'],
      }),
    ).toEqual({ date: '2026-07-11T03:00:00.000Z', status: 'Concluída' });
    expect(
      normalizeCalendarActivityPatch({ status: '\u200b' as CalendarActivity['status'] }),
    ).toEqual({});
  });
});

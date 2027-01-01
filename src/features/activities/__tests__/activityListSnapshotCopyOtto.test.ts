import { describe, expect, it } from 'vitest';
import {
  activityLeadLabel,
  activityListDateLabel,
  normalizeActivityListSnapshots,
  normalizeDueReminders,
  normalizeFollowUpTemplates,
  normalizeLeadSearchResults,
} from '../domain/activityListSnapshot.js';

const INV = '\u200b\ufeff';

describe('snapshot cliente da lista de atividades com artefato de cópia (FIX-AGENDA-58)', () => {
  it('atividade legada em variante casa id/tipo/status/data/hora/dono e deduplica', () => {
    const base = {
      id: `ａｔｉｖ-１${INV}`,
      type: 'Ｌｉｇａçãｏ',
      status: 'Ｐｅｎｄｅｎｔｅ',
      date: '２０２６-１２-２２Ｔ１２:００:００.０００Ｚ',
      time: '０９:３０',
      owner: 'Ｍａｒｉａ',
      observations: INV,
      leadId: 'ｌｅａｄ-１',
    };
    const out = normalizeActivityListSnapshots([base, { ...base, id: 'ativ-1' }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'ativ-1',
      type: 'Ligação',
      status: 'Pendente',
      date: '2026-12-22T12:00:00.000Z',
      time: '09:30',
      owner: 'Maria',
      observations: null,
      leadId: 'lead-1',
    });
    expect(activityListDateLabel(base.date)).not.toBe('—');
    expect(activityListDateLabel(INV)).toBe('—');
  });

  it('lembrete em variante casa tipo/hora e minutos textuais', () => {
    const out = normalizeDueReminders([
      {
        activity: {
          id: 'ａ１',
          type: 'Ｒｅｕｎｉãｏ',
          time: '１４:００',
          status: 'Pendente',
          date: '2026-12-21',
          owner: 'Ana',
          observations: null,
          leadId: 'l1',
        },
        dueAt: '２０２６-１２-２１Ｔ１７:００:００Ｚ',
        overdue: 'ｔｒｕｅ',
        minutesUntilDue: '－３０',
      },
    ]);
    expect(out[0].activity).toMatchObject({ id: 'a1', type: 'Reunião', time: '14:00' });
    expect(out[0].overdue).toBe(true);
    expect(out[0].minutesUntilDue).toBe(-30);
  });

  it('template em variante aplica tipo/hora/offset limpos', () => {
    const out = normalizeFollowUpTemplates([
      {
        id: 'ｔ１',
        title: 'Ｐóｓ-ｄｅｍｏ',
        type: 'ＷｈａｔｓＡｐｐ',
        defaultTime: '１０:００',
        description: INV,
        suggestedOffsetDays: '３',
      },
    ]);
    expect(out[0]).toMatchObject({
      id: 't1',
      title: 'Pós-demo',
      type: 'WhatsApp',
      defaultTime: '10:00',
      description: '',
      suggestedOffsetDays: 3,
    });
  });

  it('lead da busca em variante casa id/rótulo e só-invisível não vence fallback', () => {
    const leads = normalizeLeadSearchResults([
      { id: 'ｌ１', title: INV, company: { tradeName: INV, legalName: 'Ａｃｍｅ Ｌｔｄａ' } },
      { id: 'l1', title: 'Outro', company: null },
    ]);
    expect(leads).toHaveLength(1);
    expect(activityLeadLabel(leads[0])).toBe('Negócio sem título — Acme Ltda');
    expect(activityLeadLabel({ title: 'Ｐｒｏｐｏｓｔａ', company: null })).toBe('Proposta');
  });
});

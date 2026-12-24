import { describe, expect, it } from 'vitest';
import {
  normalizeTimelineEvents,
  normalizeTimelineLeadId,
  timelineEventDateLabel,
} from '../domain/activityTimelineSnapshot.js';

const INV = '\u200b\ufeff';

describe('snapshot cliente da timeline com artefato de cópia (FIX-AGENDA-59)', () => {
  it('leadId em variante casa o registro limpo e só-invisível vale ausente', () => {
    expect(normalizeTimelineLeadId(`ｌｅａｄ-１${INV}`)).toBe('lead-1');
    expect(normalizeTimelineLeadId(INV)).toBe('');
    expect(normalizeTimelineLeadId(' lead-2 ')).toBe('lead-2');
  });

  it('evento legado em variante casa id/tipo/data e deduplica nas duas grafias', () => {
    const base = {
      id: `ｅｖｔ-１${INV}`,
      type: 'Ａｃｔｉｖｉｔｙ',
      description: `Ligação${INV} realizada`,
      createdAt: '２０２６-１２-２１Ｔ１２:００:００.０００Ｚ',
    };
    const out = normalizeTimelineEvents([base, { ...base, id: 'evt-1', type: 'activity' }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'evt-1',
      type: 'activity',
      description: 'Ligação realizada',
      createdAt: '2026-12-21T12:00:00.000Z',
    });
  });

  it('descrição só-invisível não renderiza em branco e tipo só-invisível cai no padrão', () => {
    const out = normalizeTimelineEvents([
      { id: 'evt-2', type: INV, description: INV, createdAt: INV },
    ]);
    expect(out[0].description).toBe('Evento sem descrição');
    expect(out[0].type).toBe('');
  });

  it('data em variante formata e data inválida/só-invisível vira travessão', () => {
    expect(timelineEventDateLabel('２０２６-１２-２１Ｔ１２:００:００.０００Ｚ')).not.toBe('—');
    expect(timelineEventDateLabel('２０２６-１２-２１Ｔ１２:００:００.０００Ｚ')).not.toContain(
      'Invalid',
    );
    expect(timelineEventDateLabel(INV)).toBe('—');
    expect(timelineEventDateLabel('não-é-data')).toBe('—');
  });
});

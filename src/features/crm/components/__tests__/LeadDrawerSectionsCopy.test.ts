import { describe, expect, it } from 'vitest';
import {
  leadBitrixSyncState,
  leadNoteDateLabel,
  leadNoteDraftIsEmpty,
  normalizeLeadNotes,
} from '../leadDrawerSectionsCopy.js';

const INVISIBLE = '\u200b\ufeff';

describe('FIX-PIPELINES-57 notas/Bitrix do drawer na variante de copia', () => {
  it('nota legada em variante casa id/data e deduplica nas duas grafias', () => {
    const notes = normalizeLeadNotes([
      {
        id: 'ｎｏｔｅ-１',
        content: 'Ligou e pediu proposta',
        createdAt: '２０２６-１２-２０T１２:００:００.０００Z',
      },
      { id: 'note-1', content: 'Ligou e pediu proposta', createdAt: '2026-12-20T12:00:00.000Z' },
    ] as never);
    expect(notes).toHaveLength(1);
    expect(notes[0].id).toBe('note-1');
    expect(leadNoteDateLabel(notes[0].createdAt)).not.toBe('—');
    expect(leadNoteDateLabel('２０２６-１２-２０T１２:００:００.０００Z')).not.toBe('—');
  });

  it('conteudo so-invisivel vale ausente e rascunho so-invisivel nao habilita envio', () => {
    const notes = normalizeLeadNotes([
      { id: 'n1', content: INVISIBLE, createdAt: '2026-12-20T12:00:00.000Z' },
      { id: 'n2', content: 'Real', createdAt: INVISIBLE },
    ] as never);
    expect(notes).toHaveLength(1);
    expect(notes[0].id).toBe('n2');
    expect(leadNoteDateLabel(notes[0].createdAt)).toBe('—');
    expect(leadNoteDraftIsEmpty(INVISIBLE)).toBe(true);
    expect(leadNoteDraftIsEmpty('  oi ')).toBe(false);
  });

  it('Bitrix so-invisivel nao finge sincronizado e id em variante casa a forma limpa', () => {
    expect(leadBitrixSyncState({ bitrixLeadId: INVISIBLE, bitrixDealId: null } as never)).toEqual({
      syncedId: null,
      syncedAtLabel: null,
      syncError: null,
    });
    const state = leadBitrixSyncState({
      bitrixLeadId: '１２３４５',
      bitrixDealId: null,
      bitrixSyncedAt: '２０２６-１２-２０T１２:００:００.０００Z',
      bitrixSyncError: INVISIBLE,
    } as never);
    expect(state.syncedId).toBe('12345');
    expect(state.syncedAtLabel).not.toBeNull();
    expect(state.syncError).toBeNull();
  });

  it('erro de sync real em variante exibe limpo e data invalida nao vira Invalid Date', () => {
    const state = leadBitrixSyncState({
      bitrixLeadId: null,
      bitrixDealId: '９９',
      bitrixSyncedAt: 'nao-e-data',
      bitrixSyncError: 'Ｔｉｍｅｏｕｔ no portal',
    } as never);
    expect(state.syncedId).toBe('99');
    expect(state.syncedAtLabel).toBeNull();
    expect(state.syncError).toBe('Timeout no portal');
  });
});

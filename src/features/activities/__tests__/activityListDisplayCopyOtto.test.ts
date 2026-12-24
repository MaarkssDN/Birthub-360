import { describe, expect, it } from 'vitest';
import {
  activityListSearchKey,
  cleanActivityStatus,
  matchesActivityListFilter,
} from '../domain/activityListFilter.js';

/**
 * FIX-AGENDA-43: a lista comparava status/tipo/owner/busca crus — linha
 * legada/importada com artefato de cópia (fullwidth/invisível) aparecia
 * como pendente mesmo concluída/cancelada, o toggle concluía de novo em
 * vez de reabrir, tipo perdia ícone/cor e os filtros "minhas"/busca não
 * casavam a forma limpa (backend já limpa nas FIX-AGENDA-34/41/42).
 */
describe('lista de atividades com artefato de cópia', () => {
  it('status/tipo legados fullwidth/invisível casam a forma limpa', () => {
    expect(cleanActivityStatus('Ｃｏｎｃｌｕíｄａ\ufeff')).toBe('Concluída');
    expect(cleanActivityStatus('Cancelada\u200b')).toBe('Cancelada');
    expect(activityListSearchKey('ＷｈａｔｓＡｐｐ\u200b')).toBe('whatsapp');
    expect(activityListSearchKey('\u200b\ufeff')).toBe('');
    expect(activityListSearchKey(undefined)).toBe('');
  });

  it('filtro "minhas" e busca casam owner/tipo/observações copiados', () => {
    const activity = {
      owner: 'Ｍａｒｉａ\u200b Silva',
      type: 'Ｌｉｇａçãｏ',
      observations: 'Retornar ＳＥＧＵＮＤＡ\ufeff de manhã',
    };
    expect(
      matchesActivityListFilter(activity, {
        mineOnly: true,
        currentUserName: 'Maria Silva',
        searchTerm: '',
      }),
    ).toBe(true);
    expect(
      matchesActivityListFilter(activity, {
        mineOnly: false,
        currentUserName: 'Maria Silva',
        searchTerm: 'ｓｅｇｕｎｄａ',
      }),
    ).toBe(true);
    expect(
      matchesActivityListFilter(activity, {
        mineOnly: true,
        currentUserName: 'João Silva',
        searchTerm: '',
      }),
    ).toBe(false);
  });

  it('busca/nome só-invisível vale como ausente, sem esvaziar a lista', () => {
    const activity = { owner: 'Maria Silva', type: 'Tarefa', observations: '' };
    expect(
      matchesActivityListFilter(activity, {
        mineOnly: true,
        currentUserName: '\u200b\ufeff',
        searchTerm: '\u00ad',
      }),
    ).toBe(true);
    expect(
      matchesActivityListFilter(activity, {
        mineOnly: false,
        currentUserName: 'Maria Silva',
        searchTerm: 'inexistente',
      }),
    ).toBe(false);
  });
});

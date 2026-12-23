import { describe, expect, it } from 'vitest';

import { sanitizeNewsItems, validateEnrichmentShape } from '../aiSchemas';

// FIX-PROSPECCAO-62 — Base A sintética: nenhum dado real.
describe('aiSchemas — chaves internas da notícia em variante', () => {
  it('title/source e opcionais em variante casam a forma limpa', () => {
    const { validItems, droppedCount } = sanitizeNewsItems([
      {
        ｔｉｔｌｅ: 'Empresa\u200b expande',
        'sour\u200bce': 'Portal',
        ｄａｔｅ: '2026-12-22',
        ｓｎｉｐｐｅｔ: 'Resumo\ufeff curto',
        ｕｒｌ: 'ｈｔｔｐｓ：／／exemplo.com/noticia',
        ｒｅｌｅｖａｎｃｅ: 'alta',
      },
    ]);
    expect(droppedCount).toBe(0);
    expect(validItems).toEqual([
      {
        title: 'Empresa expande',
        source: 'Portal',
        date: '2026-12-22',
        snippet: 'Resumo curto',
        url: 'https://exemplo.com/noticia',
        relevance: 'alta',
      },
    ]);
  });

  it('ocorrência limpa vence a variante; só-invisível na variante não inventa campo', () => {
    const { validItems, droppedCount } = sanitizeNewsItems([
      {
        title: 'Título limpo',
        ｔｉｔｌｅ: 'Título em variante',
        source: 'Portal',
        ｓｎｉｐｐｅｔ: '\u200b\ufeff',
        ｕｒｌ: '\u200b',
      },
    ]);
    expect(droppedCount).toBe(0);
    expect(validItems).toHaveLength(1);
    expect(validItems[0].title).toBe('Título limpo');
    expect(validItems[0].snippet).toBe('');
    expect(validItems[0].url).toBeUndefined();
  });

  it('title/source só-invisível em variante segue descartado, sem inventar notícia', () => {
    const { validItems, droppedCount } = sanitizeNewsItems([
      { ｔｉｔｌｅ: '\u200b', ｓｏｕｒｃｅ: 'Portal' },
      { ｔｉｔｌｅ: 'Manchete', ｓｏｕｒｃｅ: '\ufeff' },
      { ｔｉｔｌｅ: 42, ｓｏｕｒｃｅ: 'Portal' },
    ]);
    expect(validItems).toEqual([]);
    expect(droppedCount).toBe(3);
  });

  it('enrichment preserva notícia com chaves internas em variante', () => {
    const shape = validateEnrichmentShape({
      news_dossier: {
        company_overview: 'Visão',
        recent_news: [
          {
            ｔｉｔｌｅ: 'Empresa expande',
            ｓｏｕｒｃｅ: 'Portal',
            ｄａｔｅ: '2026-12-22',
            ｓｎｉｐｐｅｔ: 'Resumo',
            ｒｅｌｅｖａｎｃｅ: 'alta',
          },
        ],
        decision_maker_insights: 'Decisor novo',
        commercial_hooks: ['Expansão'],
      },
      copies: { cold_email: 'Olá' },
    });
    expect(shape.valid).toBe(true);
    expect(shape.errors).toEqual([]);
    expect(shape.newsDossier?.recent_news).toHaveLength(1);
    expect(shape.newsDossier?.recent_news[0].title).toBe('Empresa expande');
    expect(shape.newsDossier?.recent_news[0].source).toBe('Portal');
  });
});

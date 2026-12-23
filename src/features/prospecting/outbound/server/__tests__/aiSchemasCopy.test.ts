import { describe, expect, it } from 'vitest';

import {
  safeParseJson,
  sanitizeNewsItems,
  validateCopiesShape,
  validateEnrichmentShape,
} from '../aiSchemas';

// FIX-PROSPECCAO-61 — Base A sintética: nenhum dado real.
describe('aiSchemas — saída de IA em variante fullwidth/invisível', () => {
  it('JSON com estrutura fullwidth/invisível parseia sem cair no fallback', () => {
    const fullwidth = safeParseJson('｛＂ｃｏｌｄ＿ｅｍａｉｌ＂：＂Olá＂｝');
    expect(fullwidth.ok).toBe(true);
    expect(fullwidth.value).toEqual({ cold_email: 'Olá' });

    const invisible = safeParseJson('{\u200b"cold_email": "Olá"\ufeff}');
    expect(invisible.ok).toBe(true);
    expect(invisible.value).toEqual({ cold_email: 'Olá' });

    // JSON normal: valor fullwidth legítimo não é dobrado.
    const normal = safeParseJson('{"cold_email":"ｔｅｘｔｏ"}');
    expect(normal.ok).toBe(true);
    expect(normal.value).toEqual({ cold_email: 'ｔｅｘｔｏ' });

    // Inválido real segue inválido, sem inventar objeto.
    expect(safeParseJson('não é json').ok).toBe(false);
  });

  it('chaves de copies em variante casam o campo limpo; só-invisível é inválido', () => {
    const shape = validateCopiesShape({
      ｃｏｌｄ＿ｅｍａｉｌ: 'Assunto\u200b direto',
      'whats\u200bapp': 'Oi!',
      linkedin: '\u200b\ufeff',
      cold_call: 'Ligar cedo',
      ｃｏｌｄ＿ｃａｌｌ: 'duplicado em variante',
    });
    expect(shape.validFields.cold_email).toBe('Assunto direto');
    expect(shape.validFields.whatsapp).toBe('Oi!');
    expect(shape.validFields.cold_call).toBe('Ligar cedo');
    expect(shape.invalidFields).toEqual(['linkedin']);
    expect(shape.valid).toBe(false);
  });

  it('notícia só-invisível é descartada e duplicada em variante conta uma vez', () => {
    const { validItems, droppedCount } = sanitizeNewsItems([
      { title: '\u200b', source: 'Portal', date: '', snippet: '', relevance: '' },
      {
        title: 'Empresa\u200b expande',
        source: 'Portal',
        date: '2026-12-22',
        snippet: 'Resumo',
        url: 'ｈｔｔｐｓ：／／exemplo.com/noticia',
        relevance: 'alta',
      },
      {
        title: 'Ｅｍｐｒｅｓａ ｅｘｐａｎｄｅ',
        source: 'ｐｏｒｔａｌ',
        date: '',
        snippet: '',
        relevance: '',
      },
    ]);
    expect(droppedCount).toBe(1);
    expect(validItems).toHaveLength(1);
    expect(validItems[0].title).toBe('Empresa expande');
    expect(validItems[0].url).toBe('https://exemplo.com/noticia');
  });

  it('enrichment com chaves em variante valida; hook só-invisível/duplicado sai', () => {
    const shape = validateEnrichmentShape({
      ｎｅｗｓ＿ｄｏｓｓｉｅｒ: {
        company_overview: '\u200b',
        recent_news: [],
        decision_maker_insights: 'Decisor\u200b novo',
        commercial_hooks: ['Expansão', '\u200b', 'Ｅｘｐａｎｓãｏ'],
      },
      copies: { cold_email: 'Olá' },
    });
    expect(shape.valid).toBe(true);
    expect(shape.newsDossier?.company_overview).toBe('');
    expect(shape.newsDossier?.decision_maker_insights).toBe('Decisor novo');
    expect(shape.newsDossier?.commercial_hooks).toEqual(['Expansão']);
    expect(shape.copies?.validFields.cold_email).toBe('Olá');
  });
});

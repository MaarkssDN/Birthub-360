import { describe, expect, it } from 'vitest';
import { validateLead } from '../../../src/lib/ai/structured/validate.js';

describe('validateLead — artefato de cópia na resposta da IA', () => {
  it('JSON com estrutura fullwidth valida sem inventar valor', async () => {
    const r = await validateLead('｛＂ｎｏｍｅ＂：＂Maria Santos＂，＂ｅｍａｉｌ＂：＂maria@empresa.com＂｝');
    expect(r.success).toBe(true);
    expect(r.data?.nome).toBe('Maria Santos');
    expect(r.data?.email).toBe('maria@empresa.com');
  });

  it('cerca de código (inclusive fullwidth) e invisível entre tokens validam', async () => {
    const r = await validateLead(
      '｀｀｀ｊｓｏｎ\n{\u200b"nome": "Maria Santos", "email": "maria@empresa.com"}\n｀｀｀',
    );
    expect(r.success).toBe(true);
    expect(r.data?.nome).toBe('Maria Santos');
  });

  it('chave em variante casa o campo limpo; ocorrência limpa vence a variante', async () => {
    const r = await validateLead(
      '{"ｎｏｍｅ":"Variante","nome":"Maria Santos","ｅｍａｉｌ":"maria@empresa.com"}',
    );
    expect(r.success).toBe(true);
    expect(r.data?.nome).toBe('Maria Santos');
    expect(r.data?.email).toBe('maria@empresa.com');
  });

  it('inválido real segue falhando e parcial usa chave em variante', async () => {
    const bad = await validateLead('｛＂ｎｏｍｅ＂：＂Maria＂，＂ｅｍａｉｌ＂：＂invalido＂｝', {
      maxRetries: 1,
      fallbackToPartial: true,
    });
    expect(bad.success).toBe(false);
    expect(bad.partialData?.nome).toBe('Maria');
    const notJson = await validateLead('isso não é json', { maxRetries: 1 });
    expect(notJson.success).toBe(false);
    expect(notJson.error).toContain('JSON parse error');
  });
});

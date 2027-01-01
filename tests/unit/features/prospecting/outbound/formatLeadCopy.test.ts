/**
 * FIX-PROSPECCAO-50 — cópia de PDF/planilha/página (fullwidth/zero-width) na
 * fronteira do lead outbound: validação de campos alterados, snapshot legado
 * formatado para o client e proteção do roteiro já enviado.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  formatLeadRow,
  upsertMessageWithVersioning,
  validateChangedLeadFields,
} from '@/features/prospecting/outbound/server/utils/formatLead.js';

// CNPJ válido conhecido (dígitos verificadores conferem).
const CNPJ = '11222333000181';

describe('FIX-PROSPECCAO-50 validateChangedLeadFields', () => {
  it('aceita CNPJ/telefone/e-mails copiados em variante e ignora só-invisível', () => {
    const errors = validateChangedLeadFields(
      {
        cnpj: '１１．２２２．３３３／０００１-８１',
        phone: '（１１） ９８７６５-４３２１',
        corporate_email: 'Ｃｏｎｔａｔｏ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
        decision_maker_email: '​﻿',
      },
      {},
    );
    expect(errors).toEqual([]);
  });

  it('mesmo valor em outra grafia não conta como alteração de legado imperfeito', () => {
    // Legado gravado imperfeito reenviado na variante da mesma grafia não pode
    // travar a edição (contrato da função: só valida mudança real).
    const errors = validateChangedLeadFields(
      { corporate_email: 'contato@empresa.com.br​' },
      { corporate_email: 'ｃｏｎｔａｔｏ＠ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ' },
    );
    expect(errors).toEqual([]);
    // E CNPJ realmente inválido em variante segue recusado.
    expect(validateChangedLeadFields({ cnpj: '１１１１１１１１１１１１１１' }, {})).toHaveLength(1);
    expect(CNPJ).toHaveLength(14);
  });
});

describe('FIX-PROSPECCAO-50 formatLeadRow', () => {
  it('snapshot legado em variante sai casável, sem duplicado nem só-invisível', () => {
    const lead: any = {
      cnpj: '１１．２２２．３３３／０００１-８１',
      phone: '（１１） ３３３３-４４４４',
      corporate_email: 'Ｃｏｎｔａｔｏ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      stage: 'ｑｕａｌｉｆｉｃａｄｏ​',
      tags: JSON.stringify(['ｖｉｐ', 'vip​', '​']),
      decision_maker_name: 'Ｍａｒｉａｎａ​',
      decision_maker_title: '​',
      decision_maker_email: 'Ｍａｒｉａｎａ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      decision_maker_emails: JSON.stringify([
        'mariana@empresa.com.br',
        'ＭＡＲＩＡＮＡ＠ＥＭＰＲＥＳＡ．ＣＯＭ．ＢＲ',
        '​',
      ]),
      decision_maker_phone: '（１１） ９８７６５-４３２１',
      decision_maker_phones: ['(11) 98765-4321', '​'],
      decision_maker_linkedin: '​',
      qsa: JSON.stringify([
        { nome_socio: 'Ｍａｒｉａｎａ​', qualificacao_socio: 'Ｓóｃｉａ' },
        { nome_socio: '​', qualificacao_socio: '​' },
      ]),
    };
    const messages = [
      { channel: 'ｗｈａｔｓａｐｐ', content: 'Olá, tudo bem com você?', engine_used: 'ｇｐｔ​' },
      { channel: 'email', content: '​​​​​​​​​​​​​​​', engine_used: '​' },
    ];

    const out = formatLeadRow(lead, messages);

    expect(out.cnpj).toBe('11.222.333/0001-81');
    expect(out.phone).toBe('(11) 3333-4444');
    expect(out.corporate_email).toBe('Contato@Empresa.com.br');
    expect(out.stage).toBe('qualificado');
    expect(out.tags).toEqual(['vip']);
    expect(out.decision_maker_emails).toEqual(['mariana@empresa.com.br']);
    expect(out.decision_maker_phones).toEqual(['(11) 98765-4321']);
    expect(out.qsa).toEqual([{ nome_socio: 'Mariana', qualificacao_socio: 'Sócia' }]);
    expect(out.copies).toEqual({
      whatsapp: 'Olá, tudo bem com você?',
      email: '',
    });
    expect(out.copies_generated).toBe(true);
    expect(out.engine_used).toBe('gpt');
    expect(out.decision_makers).toEqual([
      {
        name: 'Mariana',
        title: 'Decisor',
        email: 'Mariana@Empresa.com.br',
        emails: ['mariana@empresa.com.br'],
        phone: '(11) 98765-4321',
        phones: ['(11) 98765-4321'],
        linkedin: '',
      },
    ]);
  });

  it('stage/nome só-invisíveis caem no padrão e conteúdo só-invisível não é roteiro', () => {
    const out = formatLeadRow(
      { stage: '​﻿', decision_maker_name: '​', is_enriched: '​' },
      [{ channel: '​', content: '​​​​​​​​​​​​​​​', engine_used: null }],
    );
    expect(out.stage).toBe('prospecto');
    expect(out.decision_makers).toEqual([]);
    expect(out.copies).toEqual({});
    expect(out.copies_generated).toBe(false);
    expect(out.is_enriched).toBe(false);
  });
});

describe('FIX-PROSPECCAO-50 upsertMessageWithVersioning', () => {
  it("status 'sent' em variante protege o roteiro enviado sem force", async () => {
    const db = {
      exec: vi.fn(async () => [
        { values: [['Roteiro já enviado ao cliente.', 'ｓｅｎｔ​']] },
      ]),
      run: vi.fn(async () => {}),
    };
    const result = await upsertMessageWithVersioning(db, {
      msgId: 'msg-1',
      campaignId: 'camp-1',
      leadId: 'lead-1',
      channel: 'ｗｈａｔｓａｐｐ',
      content: 'Roteiro novo gerado.',
      engineUsed: 'ｇｐｔ​',
    });
    expect(result).toEqual({ content: 'Roteiro já enviado ao cliente.', skipped: true });
    expect(db.run).not.toHaveBeenCalled();
  });

  it('grava canal/engine limpos e versiona conteúdo anterior real', async () => {
    const db = {
      exec: vi.fn(async () => [{ values: [['Roteiro anterior válido.', 'reviewed']] }]),
      run: vi.fn(async () => {}),
    };
    const result = await upsertMessageWithVersioning(db, {
      msgId: 'msg-1',
      campaignId: 'camp-1',
      leadId: 'lead-1',
      channel: 'ｗｈａｔｓａｐｐ​',
      content: 'Roteiro novo gerado.',
      engineUsed: 'ｇｐｔ​',
    });
    expect(result.skipped).toBe(false);
    const insert = db.run.mock.calls.find(([sql]: any[]) => String(sql).includes('INSERT INTO messages'));
    expect(insert?.[1]).toContain('whatsapp');
    expect(insert?.[1]).toContain('gpt');
  });
});

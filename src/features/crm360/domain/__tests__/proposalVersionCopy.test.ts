import { describe, expect, it } from 'vitest';
import { draftNextProposalVersion } from '../../../../shared/domain/proposal.js';

describe('FIX-CRM-RECEITA-21 — versão de proposta sem campo invisível ou fullwidth', () => {
  it('snapshot copiado casa a forma limpa no histórico imutável', () => {
    // Cópia de PDF/planilha/página ou chamador interno/IA: moeda/SKU/título
    // em largura total ou com zero-width gravavam incasáveis na versão —
    // agrupamento por moeda e busca por SKU nunca achavam a proposta.
    const draft = draftNextProposalVersion([], {
      documentId: 'ｄｏｃ-１\u200b',
      snapshot: {
        title: 'Ｐｒｏｐｏｓｔａ\ufeff São Paulo',
        currency: 'ｂｒｌ',
        lineItems: [
          {
            name: 'Ｍｏｎｉｔｏｒａｍｅｎｔｏ\u200b de risco',
            sku: 'ＲＩＳＫ-０１',
            quantity: 2,
            unitPrice: 500,
            discountPercent: 10,
            taxPercent: 5,
            total: 945,
          },
        ],
        subtotal: 1000,
        discount: 100,
        tax: 45,
        total: 945,
        notes: null,
        terms: null,
      },
      changedBy: 'ｕｓｅｒ-２\u200b',
      changeReason: 'Ｄｅｓｃｏｎｔｏ\ufeff adicional',
    });
    expect(draft.documentId).toBe('doc-1');
    expect(draft.snapshot.title).toBe('Proposta São Paulo');
    expect(draft.snapshot.currency).toBe('brl');
    expect(draft.snapshot.lineItems[0]?.name).toBe('Monitoramento de risco');
    expect(draft.snapshot.lineItems[0]?.sku).toBe('RISK-01');
    expect(draft.changedBy).toBe('user-2');
    expect(draft.changeReason).toBe('Desconto adicional');
    expect(draft.versionNumber).toBe(1);
  });

  it('ator/motivo/SKU/nota só-invisível valem como ausentes, não como presentes', () => {
    const draft = draftNextProposalVersion([], {
      documentId: 'doc-1',
      snapshot: {
        title: 'Proposta',
        currency: 'BRL',
        lineItems: [
          {
            name: 'Item',
            sku: '\u200b\ufeff',
            quantity: 1,
            unitPrice: 100,
            discountPercent: 0,
            taxPercent: 0,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        notes: '\u200b\ufeff',
        terms: 'Pagamento em 30 dias',
      },
      changedBy: '\u200b\ufeff',
      changeReason: '\u00ad',
    });
    expect(draft.snapshot.lineItems[0]?.sku).toBeNull();
    expect(draft.snapshot.notes).toBeNull();
    expect(draft.snapshot.terms).toBe('Pagamento em 30 dias');
    expect(draft.changedBy).toBeNull();
    expect(draft.changeReason).toBeNull();
  });
});

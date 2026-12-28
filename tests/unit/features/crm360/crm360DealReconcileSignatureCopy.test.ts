/**
 * FIX-CRM-RECEITA-38 — schemas restantes de receita (deal, reconciliação
 * Stripe e solicitação de assinatura) com artefato de cópia: IDs, valor,
 * moeda, data e e-mail em largura total ou com zero-width reprovavam na rota
 * ou não casavam o registro gravado na forma limpa; nome só-invisível passava
 * no `min(1)` (trim não remove zero-width).
 */
import { describe, expect, it } from 'vitest';
import {
  crmDealSchema,
  crmDocumentSignatureRequestSchema,
  crmReconcileFaturaStripePaymentSchema,
} from '../../../../src/features/crm360/crm360.schema.js';

describe('crm360.schema receita restante — artefato de cópia', () => {
  it('deal em variante normaliza título/IDs/valor/moeda/data', () => {
    const deal = crmDealSchema.parse({
      title: '​Expansão comercial​',
      companyId: 'ｃｏｍｐａｎｙ-１',
      contactId: 'ｃｏｎｔａｃｔ-２',
      owner: '​Ravi',
      source: 'Ｐｌａｎｉｌｈａ',
      amount: '１.０００,００',
      currency: 'ｂｒｌ',
      probability: '４０',
      expectedCloseAt: '２０２７-０１-０４Ｔ１２:００:００.０００Ｚ',
      pipelineId: 'ｐｉｐｅｌｉｎｅ-１',
      pipelineStageId: 'ｓｔａｇｅ-１',
    } as never);
    expect(deal.title).toBe('Expansão comercial');
    expect(deal.companyId).toBe('company-1');
    expect(deal.contactId).toBe('contact-2');
    expect(deal.owner).toBe('Ravi');
    expect(deal.source).toBe('Planilha');
    expect(deal.amount).toBe(1000);
    expect(deal.currency).toBe('BRL');
    expect(deal.probability).toBe(40);
    expect(deal.expectedCloseAt).toBe('2027-01-04T12:00:00.000Z');
    expect(deal.pipelineId).toBe('pipeline-1');
    expect(deal.pipelineStageId).toBe('stage-1');
  });

  it('reconciliação Stripe em variante casa IDs na forma limpa', () => {
    const reconcile = crmReconcileFaturaStripePaymentSchema.parse({
      connectionId: '​ｃｏｎｎ-１​',
      paymentIntentId: 'ｐｉ＿１２３',
    } as never);
    expect(reconcile.connectionId).toBe('conn-1');
    expect(reconcile.paymentIntentId).toBe('pi_123');
  });

  it('assinatura em variante normaliza e-mail e nome do signatário', () => {
    const signature = crmDocumentSignatureRequestSchema.parse({
      signerEmail: '​ｓｉｇｎｅｒ＠ｅｘｅｍｐｌｏ．ｃｏｍ​',
      signerName: '​Maria Silva​',
    } as never);
    expect(signature.signerEmail).toBe('signer@exemplo.com');
    expect(signature.signerName).toBe('Maria Silva');
  });

  it('só-invisível/inválido rejeita explícito e defaults seguem documentados', () => {
    expect(() =>
      crmReconcileFaturaStripePaymentSchema.parse({
        connectionId: '​﻿',
        paymentIntentId: 'pi_123',
      } as never),
    ).toThrow();
    expect(() =>
      crmDealSchema.parse({ title: 'Deal', amount: '​' } as never),
    ).toThrow();
    expect(() =>
      crmDocumentSignatureRequestSchema.parse({ signerEmail: '​﻿' } as never),
    ).toThrow();
    expect(() =>
      crmDocumentSignatureRequestSchema.parse({ signerName: '​﻿' } as never),
    ).toThrow();
    const deal = crmDealSchema.parse({ title: 'Deal' });
    expect(deal.amount).toBe(0);
    expect(deal.currency).toBe('BRL');
  });
});

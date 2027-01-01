/**
 * FIX-CRM-RECEITA-37 — schemas de entrada crm360 (produto/item/documento) com
 * artefato de cópia: numérico/enum/moeda textuais em largura total ou com
 * zero-width (planilha/PDF/IA) reprovavam na rota apesar de cálculo e
 * repositório já aceitarem a forma limpa; nome só-invisível passava no
 * `min(1)` (trim não remove zero-width) e moeda em variante era gravada crua.
 */
import { describe, expect, it } from 'vitest';
import {
  crmDocumentSchema,
  crmProductSchema,
} from '../../../../src/features/crm360/crm360.schema.js';

describe('crm360.schema — artefato de cópia', () => {
  it('produto em variante normaliza tipo/moeda/numéricos/ativo', () => {
    const product = crmProductSchema.parse({
      name: '​Consultoria​',
      sku: 'ＳＫＵ-１',
      type: 'Ｐｒｏｄｕｔｏ',
      unit: 'ｕｎ',
      price: '１.０００,００',
      cost: '５００',
      currency: 'ｂｒｌ',
      taxPercent: '１０',
      active: 'ｆａｌｓｅ',
      stockQuantity: '３',
    } as never);
    expect(product.name).toBe('Consultoria');
    expect(product.sku).toBe('SKU-1');
    expect(product.type).toBe('Produto');
    expect(product.unit).toBe('un');
    expect(product.price).toBe(1000);
    expect(product.cost).toBe(500);
    expect(product.currency).toBe('BRL');
    expect(product.taxPercent).toBe(10);
    expect(product.active).toBe(false);
    expect(product.stockQuantity).toBe(3);
  });

  it('documento em variante normaliza tipo/status/itens sem inventar default', () => {
    const document = crmDocumentSchema.parse({
      type: 'Ｐｒｏｐｏｓｔａ',
      status: 'Ｅｎｖｉａｄｏ',
      title: '​Proposta comercial',
      currency: 'ＵＳＤ',
      discount: '５０,００',
      lineItems: [
        {
          name: 'Serviço',
          quantity: '２',
          unitPrice: '１００',
          discountPercent: '１０',
          taxPercent: '０',
        },
      ],
    } as never);
    expect(document.type).toBe('Proposta');
    expect(document.status).toBe('Enviado');
    expect(document.title).toBe('Proposta comercial');
    expect(document.currency).toBe('USD');
    expect(document.discount).toBe(50);
    expect(document.lineItems[0].quantity).toBe(2);
    expect(document.lineItems[0].unitPrice).toBe(100);
    expect(document.lineItems[0].discountPercent).toBe(10);
  });

  it('só-invisível/inválido rejeita explícito, nunca default nem nome em branco', () => {
    expect(() =>
      crmProductSchema.parse({ name: '​﻿', price: 10 } as never),
    ).toThrow();
    expect(() =>
      crmProductSchema.parse({ name: 'X', price: '​' } as never),
    ).toThrow();
    expect(() =>
      crmProductSchema.parse({ name: 'X', price: 10, type: 'Outro' } as never),
    ).toThrow();
    expect(() =>
      crmDocumentSchema.parse({
        type: 'Proposta',
        title: 'T',
        lineItems: [{ name: '​', quantity: 1, unitPrice: 10 }],
      } as never),
    ).toThrow();
  });

  it('defaults documentados seguem quando ausentes', () => {
    const product = crmProductSchema.parse({ name: 'X', price: 10 });
    expect(product.type).toBe('Servico');
    expect(product.currency).toBe('BRL');
    expect(product.active).toBe(true);
    expect(product.taxPercent).toBe(0);
  });
});

import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { Crm360UseCases } from '@/features/crm360/application/Crm360UseCases';
import { Crm360Controller } from '@/features/crm360/presentation/Crm360Controller';

/**
 * FIX-CRM-RECEITA-39 — as rotas de receita parseavam o corpo com o schema e
 * DESCARTAVAM o resultado; o controller repassava `req.body` cru. Defaults do
 * schema (type/unit/currency/status/discount) nunca chegavam ao repositório
 * (produto mínimo passava na rota e reprovava no repo como "type obrigatório")
 * e chave desconhecida ia no spread do Prisma (500). O controller agora usa o
 * corpo parseado — forma limpa, defaults aplicados, desconhecida descartada.
 */
function harness(useCases: Record<string, unknown>) {
  const controller = new Crm360Controller(useCases as unknown as Crm360UseCases);
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { controller, res, next, json, status };
}

function req(body: unknown, params: Record<string, string> = {}): Request {
  return {
    user: { organizationId: 'org-1', id: 'user-1' },
    body,
    params,
    query: {},
  } as unknown as Request;
}

describe('Crm360Controller — corpo de receita parseado (defaults + forma limpa)', () => {
  it('produto mínimo em variante recebe defaults e perde chave desconhecida', async () => {
    const createProduct = vi.fn().mockResolvedValue({ id: 'prod-1' });
    const { controller, res, next } = harness({ createProduct });

    await controller.createProduct(
      req({ name: 'Ｃｏｎｓｕｌｔｏｒｉａ​', price: '１.０００,００', __main__: [] }),
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(createProduct).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        name: 'Consultoria',
        price: 1000,
        type: 'Servico',
        unit: 'un',
        currency: 'BRL',
        taxPercent: 0,
        active: true,
      }),
    );
    expect(createProduct.mock.calls[0][1]).not.toHaveProperty('__main__');
  });

  it('documento em variante recebe defaults e perde chave desconhecida', async () => {
    const createDocument = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const { controller, res, next } = harness({ createDocument });

    await controller.createDocument(
      req({
        type: 'Ｆａｔｕｒａ',
        title: 'Fatura​ janeiro',
        lineItems: [{ name: 'Item', quantity: '２', unitPrice: '５００,００' }],
        organizationId: 'org-fantasma',
      }),
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    const input = createDocument.mock.calls[0][1];
    expect(input).toEqual(
      expect.objectContaining({
        type: 'Fatura',
        title: 'Fatura janeiro',
        status: 'Rascunho',
        currency: 'BRL',
        discount: 0,
      }),
    );
    expect(input.lineItems[0]).toEqual(
      expect.objectContaining({ quantity: 2, unitPrice: 500, discountPercent: 0, taxPercent: 0 }),
    );
    expect(input).not.toHaveProperty('organizationId');
  });

  it('edição de documento, reconciliação e assinatura usam a forma limpa', async () => {
    const updateDocumentContent = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const reconcileFaturaStripePayment = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const requestDocumentSignature = vi.fn().mockResolvedValue({ id: 'sig-1' });
    const { controller, res, next } = harness({
      updateDocumentContent,
      reconcileFaturaStripePayment,
      requestDocumentSignature,
    });

    await controller.updateDocumentContent(
      req(
        {
          title: 'Proposta​ revisada',
          lineItems: [{ name: 'Item', quantity: 1, unitPrice: 10 }],
          status: 'Pago',
        },
        { id: 'doc-1' },
      ),
      res,
      next,
    );
    await controller.reconcileFaturaStripePayment(
      req({ connectionId: 'ｃｏｎｎ-１​', paymentIntentId: 'ｐｉ_１２３' }, { id: 'doc-1' }),
      res,
      next,
    );
    await controller.requestDocumentSignature(
      req({ signerEmail: 'ｍａｒｉａ＠ｅｘｅｍｐｌｏ．ｃｏｍ', signerName: 'Maria​' }, { id: 'doc-1' }),
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    const update = updateDocumentContent.mock.calls[0][2];
    expect(update).toEqual(
      expect.objectContaining({ title: 'Proposta revisada', currency: 'BRL', discount: 0 }),
    );
    // status tem rota própria — não entra pela edição de conteúdo.
    expect(update).not.toHaveProperty('status');
    expect(reconcileFaturaStripePayment).toHaveBeenCalledWith(
      'org-1',
      'doc-1',
      'conn-1',
      'pi_123',
      'user-1',
    );
    expect(requestDocumentSignature.mock.calls[0][3]).toEqual({
      signerEmail: 'maria@exemplo.com',
      signerName: 'Maria',
    });
  });

  it('corpo inválido não chama o caso de uso', async () => {
    const createProduct = vi.fn();
    const { controller, res, next } = harness({ createProduct });

    await controller.createProduct(req({ name: '​', price: -1 }), res, next);

    expect(createProduct).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

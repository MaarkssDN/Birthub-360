import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { Crm360UseCases } from '@/features/crm360/application/Crm360UseCases';
import { Crm360Controller } from '@/features/crm360/presentation/Crm360Controller';

/**
 * FIX-CRM-RECEITA-40 — query repetida (`?leadId=a&leadId=b`, `?q=a&q=b`) chegava
 * como array, o `typeof === 'string'` do controller a descartava e a listagem
 * devolvia TUDO (filtro ignorado em silêncio, falso sucesso). E
 * `PUT /documents/:id/status` era a única escrita de receita sem schema:
 * status em variante ia cru e corpo ausente quebrava na desestruturação.
 */
function harness(useCases: Record<string, unknown>) {
  const controller = new Crm360Controller(useCases as unknown as Crm360UseCases);
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { controller, res, next, json, status };
}

function req(
  body: unknown,
  params: Record<string, string> = {},
  query: Record<string, unknown> = {},
): Request {
  return {
    user: { organizationId: 'org-1', id: 'user-1' },
    body,
    params,
    query,
  } as unknown as Request;
}

describe('Crm360Controller — query de receita e status de documento', () => {
  it('leadId repetido não lista todos os documentos', async () => {
    const listDocuments = vi.fn().mockResolvedValue([]);
    const { controller, res, next } = harness({ listDocuments });

    await controller.listDocuments(req(undefined, {}, { leadId: ['lead-1', 'lead-2'] }), res, next);

    expect(listDocuments).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('busca de produtos repetida não lista o catálogo inteiro', async () => {
    const listProducts = vi.fn().mockResolvedValue([]);
    const { controller, res, next } = harness({ listProducts });

    await controller.listProducts(req(undefined, {}, { q: ['consultoria', 'suporte'] }), res, next);

    expect(listProducts).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('leadId/busca únicos seguem filtrando', async () => {
    const listDocuments = vi.fn().mockResolvedValue([]);
    const listProducts = vi.fn().mockResolvedValue([]);
    const { controller, res, next } = harness({ listDocuments, listProducts });

    await controller.listDocuments(req(undefined, {}, { leadId: 'lead-1' }), res, next);
    await controller.listProducts(req(undefined, {}, { q: 'consultoria' }), res, next);
    await controller.listDocuments(req(undefined), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(listDocuments).toHaveBeenNthCalledWith(1, 'org-1', 'lead-1');
    expect(listProducts).toHaveBeenCalledWith('org-1', 'consultoria');
    expect(listDocuments).toHaveBeenNthCalledWith(2, 'org-1', undefined);
  });

  it('status em variante casa a forma limpa e corpo inválido não chama o caso de uso', async () => {
    const updateDocumentStatus = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const { controller, res, next } = harness({ updateDocumentStatus });

    await controller.updateDocumentStatus(
      req({ status: 'Ｅｎｖｉａｄｏ​' }, { id: 'doc-1' }),
      res,
      next,
    );
    expect(updateDocumentStatus).toHaveBeenCalledWith('org-1', 'doc-1', 'Enviado', 'user-1');

    await controller.updateDocumentStatus(req(undefined, { id: 'doc-1' }), res, next);
    await controller.updateDocumentStatus(req({ status: 'Inexistente' }, { id: 'doc-1' }), res, next);
    await controller.updateDocumentStatus(req({ status: ['Enviado'] }, { id: 'doc-1' }), res, next);

    expect(updateDocumentStatus).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(3);
  });
});

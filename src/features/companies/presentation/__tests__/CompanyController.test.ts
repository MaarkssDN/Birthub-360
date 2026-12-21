import { describe, expect, it, vi } from 'vitest';
import { CompanyController, parseCompanySort } from '../CompanyController.js';

/**
 * Ordenação server-side da listagem de empresas (Blueprint 45, expansão
 * DataTable): `sort`/`dir` só passam com allowlist fechada; qualquer outra
 * coisa (array/objeto por type-confusion, campo fora da lista, direção
 * inválida) ignora a ordenação e cai no default do repositório.
 */
describe('parseCompanySort', () => {
  it('aceita campo da allowlist com direção válida', () => {
    expect(parseCompanySort('tradeName', 'asc')).toEqual({
      field: 'tradeName',
      direction: 'asc',
    });
    expect(parseCompanySort('segment', 'desc')).toEqual({ field: 'segment', direction: 'desc' });
    expect(parseCompanySort('city', 'asc')).toEqual({ field: 'city', direction: 'asc' });
    expect(parseCompanySort('status', 'desc')).toEqual({ field: 'status', direction: 'desc' });
    expect(parseCompanySort('createdAt', 'desc')).toEqual({
      field: 'createdAt',
      direction: 'desc',
    });
  });

  it('rejeita campo fora da allowlist', () => {
    expect(parseCompanySort('cnpj', 'asc')).toBeUndefined();
    expect(parseCompanySort('organizationId', 'asc')).toBeUndefined();
    expect(parseCompanySort('technologies', 'asc')).toBeUndefined();
  });

  it('rejeita direção inválida ou ausente', () => {
    expect(parseCompanySort('tradeName', 'sideways')).toBeUndefined();
    expect(parseCompanySort('tradeName', undefined)).toBeUndefined();
    expect(parseCompanySort(undefined, 'asc')).toBeUndefined();
  });

  it('rejeita type-confusion (array/objeto vindos de ?sort[]=x)', () => {
    expect(parseCompanySort(['tradeName'], 'asc')).toBeUndefined();
    expect(parseCompanySort({ field: 'tradeName' }, 'asc')).toBeUndefined();
    expect(parseCompanySort('tradeName', ['asc'])).toBeUndefined();
  });
});

describe('CompanyController.getCompanies — repasse de sort', () => {
  function makeController() {
    const findCompanies = vi.fn(async () => ({ data: [], meta: { total: 0 } }));
    const controller = new CompanyController({ findCompanies } as never);
    return { controller, findCompanies };
  }

  function makeReqRes(query: Record<string, unknown>) {
    const req = { user: { organizationId: 'org-1' }, query } as never;
    const res = { json: vi.fn() } as never;
    const next = vi.fn();
    return { req, res, next };
  }

  it('repassa sort válido ao use case', async () => {
    const { controller, findCompanies } = makeController();
    const { req, res, next } = makeReqRes({
      sort: 'tradeName',
      dir: 'asc',
      page: '1',
      limit: '20',
    });

    await controller.getCompanies(req, res, next);

    expect(findCompanies).toHaveBeenCalledWith('org-1', undefined, 1, 20, {
      field: 'tradeName',
      direction: 'asc',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('sort inválido vira undefined (default do repositório), sem erro', async () => {
    const { controller, findCompanies } = makeController();
    const { req, res, next } = makeReqRes({ sort: ['tradeName'], dir: 'asc' });

    await controller.getCompanies(req, res, next);

    expect(findCompanies).toHaveBeenCalledWith(
      'org-1',
      undefined,
      expect.any(Number),
      expect.any(Number),
      undefined,
    );
    expect(next).not.toHaveBeenCalled();
  });
});

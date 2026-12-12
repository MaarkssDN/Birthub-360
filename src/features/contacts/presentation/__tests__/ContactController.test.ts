import { describe, expect, it, vi } from 'vitest';
import { ContactController, parseContactSort } from '../ContactController.js';

/**
 * Ordenação server-side da listagem de contatos (Blueprint 45, Onda 0B):
 * `sort`/`dir` só passam com allowlist fechada; qualquer outra coisa
 * (array/objeto por type-confusion, campo fora da lista, direção inválida)
 * ignora a ordenação e cai no default do repositório.
 */
describe('parseContactSort', () => {
  it('aceita campo da allowlist com direção válida', () => {
    expect(parseContactSort('name', 'asc')).toEqual({ field: 'name', direction: 'asc' });
    expect(parseContactSort('seniority', 'desc')).toEqual({
      field: 'seniority',
      direction: 'desc',
    });
    expect(parseContactSort('createdAt', 'desc')).toEqual({
      field: 'createdAt',
      direction: 'desc',
    });
  });

  it('rejeita campo fora da allowlist', () => {
    expect(parseContactSort('email', 'asc')).toBeUndefined();
    expect(parseContactSort('organizationId', 'asc')).toBeUndefined();
  });

  it('rejeita direção inválida ou ausente', () => {
    expect(parseContactSort('name', 'sideways')).toBeUndefined();
    expect(parseContactSort('name', undefined)).toBeUndefined();
    expect(parseContactSort(undefined, 'asc')).toBeUndefined();
  });

  it('rejeita type-confusion (array/objeto vindos de ?sort[]=x)', () => {
    expect(parseContactSort(['name'], 'asc')).toBeUndefined();
    expect(parseContactSort({ field: 'name' }, 'asc')).toBeUndefined();
    expect(parseContactSort('name', ['asc'])).toBeUndefined();
  });
});

describe('ContactController.getContacts — repasse de sort', () => {
  function makeController() {
    const findContacts = vi.fn(async () => ({ data: [], meta: { total: 0 } }));
    const controller = new ContactController({ findContacts } as never);
    return { controller, findContacts };
  }

  function makeReqRes(query: Record<string, unknown>) {
    const req = { user: { organizationId: 'org-1' }, query } as never;
    const res = { json: vi.fn() } as never;
    const next = vi.fn();
    return { req, res, next };
  }

  it('repassa sort válido ao use case', async () => {
    const { controller, findContacts } = makeController();
    const { req, res, next } = makeReqRes({ sort: 'name', dir: 'asc', page: '1', limit: '20' });

    await controller.getContacts(req, res, next);

    expect(findContacts).toHaveBeenCalledWith('org-1', undefined, 1, 20, {
      field: 'name',
      direction: 'asc',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('sort inválido vira undefined (default do repositório), sem erro', async () => {
    const { controller, findContacts } = makeController();
    const { req, res, next } = makeReqRes({ sort: ['name'], dir: 'asc' });

    await controller.getContacts(req, res, next);

    expect(findContacts).toHaveBeenCalledWith(
      'org-1',
      undefined,
      expect.any(Number),
      expect.any(Number),
      undefined,
    );
    expect(next).not.toHaveBeenCalled();
  });
});

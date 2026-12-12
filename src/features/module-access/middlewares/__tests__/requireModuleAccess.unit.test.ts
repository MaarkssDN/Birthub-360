import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { type ModuleAccessLookup, requireModuleAccess } from '../requireModuleAccess.js';

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
}

function lookupReturning(modules: string[]): ModuleAccessLookup & {
  listGrantedModulesForUser: ReturnType<typeof vi.fn>;
} {
  return { listGrantedModulesForUser: vi.fn().mockResolvedValue(modules) };
}

const user = (role: string, organizationId: string | null = 'org-a') => ({
  user: { id: `user-${role}`, organizationId, role, email: 'x@birthhub360.test' },
});

describe('requireModuleAccess (DEM-20261211-009 a)', () => {
  it('permite (next) quando o usuário tem a concessão do módulo', async () => {
    const lookup = lookupReturning(['social-selling']);
    const req = user('SDR') as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    await requireModuleAccess('social-selling', lookup)(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
    expect(lookup.listGrantedModulesForUser).toHaveBeenCalledWith('org-a', 'user-SDR', 'SDR');
  });

  it('nega com 403 padronizado quando o usuário NÃO tem a concessão', async () => {
    const lookup = lookupReturning([]);
    const req = user('GESTOR') as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    await requireModuleAccess('social-selling', lookup)(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code: 'FORBIDDEN', moduleKey: 'social-selling' }),
    );
  });

  it('nega com 401 quando não há usuário autenticado (fail-closed, sem consultar concessões)', async () => {
    const lookup = lookupReturning(['social-selling']);
    const res = makeRes();
    const next = vi.fn();

    await requireModuleAccess('social-selling', lookup)({} as Request, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
    expect(lookup.listGrantedModulesForUser).not.toHaveBeenCalled();
  });

  it('nega com 403 quando o usuário não tem organizationId', async () => {
    const lookup = lookupReturning(['social-selling']);
    const req = user('ADMIN', null) as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    await requireModuleAccess('social-selling', lookup)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('erro ao consultar concessões vai para o errorHandler (next(err)), nunca libera', async () => {
    const boom = new Error('db down');
    const lookup: ModuleAccessLookup = {
      listGrantedModulesForUser: vi.fn().mockRejectedValue(boom),
    };
    const req = user('SDR') as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    await requireModuleAccess('social-selling', lookup)(req, res, next);

    expect(next).toHaveBeenCalledWith(boom);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejeita no boot uma moduleKey fora do catálogo', () => {
    expect(() => requireModuleAccess('modulo-inexistente' as never)).toThrow(/desconhecida/);
  });
});

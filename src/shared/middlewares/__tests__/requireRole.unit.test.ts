import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { assertUnambiguousRoleList, requireRole, sendForbidden } from '../requireRole.js';

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
}

describe('requireRole middleware', () => {
  it('chama next quando o papel do usuário está na lista permitida', () => {
    const req = { user: { role: 'ADMIN', organizationId: 'org-a' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN', 'GESTOR'])(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('chama next quando o papel do usuário tem nível maior que o mínimo exigido', () => {
    const req = { user: { role: 'ADMIN', organizationId: 'org-a' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['GESTOR'])(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('retorna 403 quando o papel do usuário não satisfaz a lista permitida (role negado)', () => {
    const req = { user: { role: 'SDR', organizationId: 'org-a' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN', 'GESTOR'])(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(next).not.toHaveBeenCalled();
  });

  it('retorna 403 para papel desconhecido/inexistente na hierarquia', () => {
    const req = { user: { role: 'SUPER_ADMIN', organizationId: 'org-a' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN'])(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('retorna 401 quando não há usuário autenticado na requisição', () => {
    const req = {} as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN'])(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, error: 'Authentication required.' }),
    );
    expect(next).not.toHaveBeenCalled();
  });
});

describe('requireRole — envelope único e defesa de tenant (DEM-20261211-009 b)', () => {
  it('403 usa o envelope único: code FORBIDDEN, requiredRoles e userRole, mantendo a mensagem', () => {
    const req = { user: { role: 'CLOSER', organizationId: 'org-a' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN', 'GESTOR'])(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      code: 'FORBIDDEN',
      error: 'Insufficient permissions. Required: ADMIN or GESTOR. Your role: CLOSER.',
      retryable: false,
      requiredRoles: ['ADMIN', 'GESTOR'],
      userRole: 'CLOSER',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('401 usa o envelope único com code UNAUTHORIZED', () => {
    const res = makeRes();
    requireRole(['ADMIN'])({} as Request, res, vi.fn());
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
      retryable: false,
    });
  });

  it('nega (403) usuário sem organizationId mesmo com papel suficiente — herdado do enforceRole', () => {
    const req = { user: { role: 'ADMIN' } } as unknown as Request;
    const res = makeRes();
    const next = vi.fn();

    requireRole(['ADMIN'])(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('nega (403) organizationId só de espaços ou não-string mesmo com papel suficiente (FIX-AUTH-70)', () => {
    // Em branco/não-string é tenant ausente: a defesa em profundidade não
    // pode passar só porque o valor é truthy.
    for (const organizationId of ['   ', ' \t\n', 123, {}, []] as unknown[]) {
      const req = { user: { role: 'ADMIN', organizationId } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      requireRole(['ADMIN'])(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
    // Tenant real segue passando exatamente como veio, sem aparar.
    const next = vi.fn();
    requireRole(['ADMIN'])(
      { user: { role: 'ADMIN', organizationId: ' org-a ' } } as unknown as Request,
      makeRes(),
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('papel malformado nega com envelope 403 sem lançar nem coagir (FIX-AUTH-85)', () => {
    // A FIX-AUTH-83 saneou o envelope do enforceRole e declarou o resíduo
    // aqui: o sendForbidden canônico interpolava userRole direto — objeto
    // com toString que lança (contexto de auth parcial/malformado, mesma
    // classe das FIX-AUTH-70/71) virava 500 em vez do 403 fail-closed, e
    // ['ADMIN'] exibia ADMIN na mensagem/payload sem ser papel string.
    const throwing = {
      toString() {
        throw new Error('toString quebrado');
      },
    };
    for (const role of [throwing, ['ADMIN'], 123, '', null] as unknown[]) {
      const req = { user: { role, organizationId: 'org-a' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      expect(() => requireRole(['ADMIN'])(req, res, next)).not.toThrow();
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: 'FORBIDDEN',
        error: 'Insufficient permissions. Required: ADMIN. Your role: UNKNOWN.',
        requiredRoles: ['ADMIN'],
        userRole: undefined,
      });
      expect(next).not.toHaveBeenCalled();
    }
    // sendForbidden é export público: lista fora da forma (a do middleware
    // é validada no boot) também não lança no join nem entra no envelope.
    for (const requiredRoles of [null, 'ADMIN', ['ADMIN', 123, throwing]] as unknown[]) {
      const res = makeRes();
      expect(() =>
        sendForbidden(res, requiredRoles as readonly string[], 'SDR'),
      ).not.toThrow();
      expect(res.status).toHaveBeenCalledWith(403);
      const payload = (res.json as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
        requiredRoles: unknown;
        userRole: unknown;
      };
      expect(payload.requiredRoles).toEqual(
        Array.isArray(requiredRoles) ? ['ADMIN'] : [],
      );
      expect(payload.userRole).toBe('SDR');
    }
    // Papel string válido segue exatamente como antes.
    const res = makeRes();
    requireRole(['ADMIN'])(
      { user: { role: 'SDR', organizationId: 'org-a' } } as unknown as Request,
      res,
      vi.fn(),
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'Insufficient permissions. Required: ADMIN. Your role: SDR.',
        userRole: 'SDR',
      }),
    );
  });

  it('papel único é piso explícito: GESTOR libera GESTOR e ADMIN, nega CLOSER', () => {
    for (const [role, allowed] of [
      ['ADMIN', true],
      ['GESTOR', true],
      ['CLOSER', false],
    ] as const) {
      const next = vi.fn();
      requireRole(['GESTOR'])(
        { user: { role, organizationId: 'org-a' } } as unknown as Request,
        makeRes(),
        next,
      );
      expect(next.mock.calls.length > 0).toBe(allowed);
    }
  });
});

describe('assertUnambiguousRoleList — listas não adjacentes são recusadas no boot', () => {
  it("recusa ['SDR', 'ADMIN'] porque também liberaria CLOSER e GESTOR", () => {
    expect(() => requireRole(['SDR', 'ADMIN'])).toThrow(/ambígua.*GESTOR, CLOSER/);
  });

  it("recusa ['ADMIN', 'CLOSER'] (pula GESTOR)", () => {
    expect(() => assertUnambiguousRoleList(['ADMIN', 'CLOSER'])).toThrow(/GESTOR/);
  });

  it('recusa papel fora da hierarquia e lista vazia', () => {
    expect(() => requireRole(['admin'])).toThrow(/desconhecido/);
    expect(() => requireRole(['SUPER_ADMIN'])).toThrow(/desconhecido/);
    expect(() => requireRole([])).toThrow(/vazia/);
  });

  it('aceita piso único e conjuntos completos do piso para cima', () => {
    for (const list of [
      ['VISUALIZADOR'],
      ['GESTOR'],
      ['ADMIN'],
      ['ADMIN', 'GESTOR'],
      ['GESTOR', 'ADMIN'],
      ['ADMIN', 'GESTOR', 'CLOSER', 'SDR'],
      ['ADMIN', 'GESTOR', 'CLOSER', 'SDR', 'VISUALIZADOR'],
    ]) {
      expect(() => assertUnambiguousRoleList(list)).not.toThrow();
    }
  });
});

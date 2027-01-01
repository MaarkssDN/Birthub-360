import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.fn();

vi.mock('../../../lib/auth.js', () => ({ auth: { api: { getSession } } }));
vi.mock('../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const { authenticateToken } = await import('../authenticateToken.js');
const { isAllowedWhilePasswordChangeRequired, isPasswordChangeRequired } = await import(
  '../../../lib/auth/must-change-password.js'
);

function makeReq(originalUrl: string): Request {
  return { headers: {}, originalUrl } as unknown as Request;
}

function makeRes() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
}

function sessionFor(mustChangePassword: unknown) {
  return {
    user: {
      id: 'u1',
      email: 'pessoa@example.com',
      role: 'GESTOR',
      organizationId: 'org1',
      mustChangePassword,
    },
  };
}

describe('authenticateToken — mustChangePassword aplicado no servidor (DEM-20261211-005)', () => {
  beforeEach(() => getSession.mockReset());

  it('FALHA ESPERADA: chamada direta de API (curl-like) com a flag ativa é bloqueada com 403', async () => {
    getSession.mockResolvedValue(sessionFor(true));
    const res = makeRes();
    const next = vi.fn();

    await authenticateToken(makeReq('/api/leads?page=1'), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code: 'PASSWORD_CHANGE_REQUIRED' }),
    );
  });

  it('bloqueia também valor não-booleano truthy da flag (fail-closed)', async () => {
    getSession.mockResolvedValue(sessionFor('true'));
    const res = makeRes();
    const next = vi.fn();

    await authenticateToken(makeReq('/api/companies'), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('SUCESSO: com a flag limpa a requisição segue normalmente', async () => {
    getSession.mockResolvedValue(sessionFor(false));
    const res = makeRes();
    const next = vi.fn();

    await authenticateToken(makeReq('/api/leads'), res, next);

    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('SUCESSO: sem a propriedade (usuário legado) a requisição segue', async () => {
    getSession.mockResolvedValue(sessionFor(undefined));
    const res = makeRes();
    const next = vi.fn();

    await authenticateToken(makeReq('/api/leads'), res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('com a flag ativa, troca de senha / sign-out / get-session continuam liberados', async () => {
    for (const url of [
      '/api/auth/change-password',
      '/api/auth/sign-out',
      '/api/auth/get-session?disableCookieCache=true',
    ]) {
      getSession.mockResolvedValue(sessionFor(true));
      const res = makeRes();
      const next = vi.fn();
      await authenticateToken(makeReq(url), res, next);
      expect(next, url).toHaveBeenCalledTimes(1);
      expect(res.status, url).not.toHaveBeenCalled();
    }
  });
});

describe('must-change-password helpers', () => {
  it('isAllowedWhilePasswordChangeRequired não é enganado por prefixo, sufixo ou path de outro recurso', () => {
    expect(isAllowedWhilePasswordChangeRequired('/api/auth/change-password/')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/auth/change-password-evil')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('/api/leads/api/auth/sign-out')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('/api/auth-extra/sessions')).toBe(false);
  });

  it('isPasswordChangeRequired: só falsy real libera', () => {
    expect(isPasswordChangeRequired(false)).toBe(false);
    expect(isPasswordChangeRequired(undefined)).toBe(false);
    expect(isPasswordChangeRequired(null)).toBe(false);
    expect(isPasswordChangeRequired(true)).toBe(true);
  });
});

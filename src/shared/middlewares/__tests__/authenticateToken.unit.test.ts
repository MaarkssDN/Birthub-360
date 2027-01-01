/**
 * FIX-AUTH-26-20261218 (Nera 96) — `authenticateToken` real, o portão de
 * sessão de praticamente toda rota autenticada. Até aqui ele só aparecia
 * MOCKADO nos unitários (frontend, calendar, tenant-forgery) e exercitado
 * indiretamente em integração: 401 sem sessão, 403 de conta bloqueada /
 * e-mail inválido / sem organização, fallback de papel e o contexto
 * (bypassRls na busca, tenant no next) eram comportamento só de leitura.
 *
 * Limite declarado: `auth.api.getSession` é mockado — sem Better Auth real,
 * sem banco/RLS e sem HTTP. `isAuthorizedLoginEmail`, `UNVERIFIED_ROLE` e
 * `requestContext` (AsyncLocalStorage) são os reais.
 * Ressalva de governança: `src/shared/**` é do Agente 01; arquivo criado
 * por critério expresso desta frente, para ciência/G4.
 */
import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('../../../lib/auth.js', () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: mocks.loggerError },
}));

import { requestContext } from '../../../lib/async-context.js';
import { authenticateToken, type AuthRequest } from '../authenticateToken.js';

const USER = {
  id: 'user-1',
  email: 'pessoa@example.com',
  role: 'GESTOR',
  organizationId: 'org-1',
};

function makeReqRes() {
  const req = { headers: { cookie: 'session=abc' } } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('authenticateToken — sem sessão', () => {
  it('getSession null: 401 genérico, next não chamado, req.user intacto', async () => {
    mocks.getSession.mockResolvedValue(null);
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: 'Autenticação necessária.',
    });
    expect(next).not.toHaveBeenCalled();
    expect((req as AuthRequest).user).toBeUndefined();
  });

  it('sessão sem user: mesmo 401', async () => {
    mocks.getSession.mockResolvedValue({ session: { id: 's1' } });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('id malformado na sessão: mesmo 401, sem next nem req.user (FIX-AUTH-90)', async () => {
    // lockedUntil/organizationId/role já eram normalizados no portão
    // (FIX-AUTH-87/88/89), mas o id propagava cru para req.user.id e
    // para o contexto (userId): ['user-1'], objeto com toString,
    // número/boolean ou só espaços de sessão malformada abriam rota
    // autenticada sem identidade na forma string — e lookup por chave
    // ou comparação a jusante pode coagir ['user-1'] para 'user-1'.
    for (const id of ['', '   ', ['user-1'], { toString: () => 'user-1' }, 42, true, null]) {
      vi.clearAllMocks();
      mocks.getSession.mockResolvedValue({ user: { ...USER, id } });
      const { req, res, next } = makeReqRes();

      await authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Autenticação necessária.',
      });
      expect(next).not.toHaveBeenCalled();
      expect((req as AuthRequest).user).toBeUndefined();
    }
  });

  it('getSession lança: 401 "Invalid session." sem ecoar a mensagem interna', async () => {
    mocks.getSession.mockRejectedValue(new Error('detalhe interno do banco'));
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    const body = (res.json as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(body).toEqual({ success: false, error: 'Invalid session.' });
    expect(JSON.stringify(body)).not.toContain('detalhe interno');
    expect(next).not.toHaveBeenCalled();
    expect(mocks.loggerError).toHaveBeenCalledTimes(1);
  });

  it('logger que lança no catch não impede o 401 genérico (FIX-AUTH-92)', async () => {
    // O catch registrava o erro antes de responder: se logger.error
    // lançasse (transporte/serialização quebrados), a exceção propagava
    // e o 401 "Invalid session." nunca era enviado — falha de sessão
    // virava 500/handler genérico em vez da resposta fail-closed.
    // Mesma classe das FIX-AUTH-75/78/81 (logger não derruba a decisão).
    mocks.getSession.mockRejectedValue(new Error('detalhe interno do banco'));
    mocks.loggerError.mockImplementation(() => {
      throw new Error('logger quebrado');
    });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: 'Invalid session.' });
    expect(next).not.toHaveBeenCalled();
    expect((req as AuthRequest).user).toBeUndefined();
  });
});

describe('authenticateToken — conta bloqueada / e-mail / organização', () => {
  it('lockedUntil futuro: 403 de bloqueio, sem next nem req.user', async () => {
    mocks.getSession.mockResolvedValue({
      user: { ...USER, lockedUntil: new Date(Date.now() + 60_000) },
    });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: 'Conta temporariamente bloqueada por segurança.',
    });
    expect(next).not.toHaveBeenCalled();
    expect((req as AuthRequest).user).toBeUndefined();
  });

  it('lockedUntil passado (string ISO): bloqueio expirado não barra', async () => {
    mocks.getSession.mockResolvedValue({
      user: { ...USER, lockedUntil: new Date(Date.now() - 60_000).toISOString() },
    });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('lockedUntil malformado: 403 fail-closed, sem next (FIX-AUTH-87)', async () => {
    // A checagem duplicada com `new Date(...).getTime()` virava NaN para
    // valor fora da forma Date/ISO e NaN > now é falso: conta com bloqueio
    // registrado malformado passava em toda rota autenticada (fail-open),
    // ao contrário do isAccountLocked canônico (FIX-AUTH-57/73).
    for (const lockedUntil of [
      'não-é-data',
      '',
      '   ',
      new Date(Number.NaN),
      Number.NaN,
      true,
      {},
      [],
      { getTime: () => Date.now() - 60_000 },
    ]) {
      vi.clearAllMocks();
      mocks.getSession.mockResolvedValue({ user: { ...USER, lockedUntil } });
      const { req, res, next } = makeReqRes();

      await authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Conta temporariamente bloqueada por segurança.',
      });
      expect(next).not.toHaveBeenCalled();
      expect((req as AuthRequest).user).toBeUndefined();
    }
  });

  it('e-mail em formato inválido na sessão: 403, sem next', async () => {
    mocks.getSession.mockResolvedValue({ user: { ...USER, email: 'sem-arroba' } });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: 'Acesso restrito ao e-mail autorizado.',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('e-mail válido não normalizado: req.user recebe a forma canônica (FIX-AUTH-91)', async () => {
    // isAuthorizedLoginEmail valida sobre a forma normalizada (trim +
    // minúsculas), mas o portão gravava user.email cru em req.user:
    // ' Pessoa@Example.COM ' passava e propagava com espaços/caixa para
    // comparações e exibição a jusante, divergindo da identidade de
    // login normalizada. A fonte grava normalizeLoginEmail.
    mocks.getSession.mockResolvedValue({
      user: { ...USER, email: ' Pessoa@Example.COM ' },
    });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect((req as AuthRequest).user.email).toBe('pessoa@example.com');
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('sem organizationId: 403, sem next (tenant nunca vem do cliente)', async () => {
    mocks.getSession.mockResolvedValue({ user: { ...USER, organizationId: '' } });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: 'Usuário sem organização vinculada.',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('organizationId malformado: 403, sem next nem req.user (FIX-AUTH-88)', async () => {
    // A FIX-AUTH-70 fechou tenant só de espaços/não-string no
    // requireRole/enforceRole, mas o portão de sessão só testava
    // falsy: '   ', ['org-1'], número/objeto truthy passavam, gravavam
    // req.user.organizationId malformado e abriam o contexto com
    // tenantId em branco/fora da forma — rota sem requireRole rodava
    // sem vínculo real de tenant.
    for (const organizationId of ['   ', ['org-1'], 42, true, {}, { toString: () => 'org-1' }]) {
      vi.clearAllMocks();
      mocks.getSession.mockResolvedValue({ user: { ...USER, organizationId } });
      const { req, res, next } = makeReqRes();

      await authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Usuário sem organização vinculada.',
      });
      expect(next).not.toHaveBeenCalled();
      expect((req as AuthRequest).user).toBeUndefined();
    }
  });
});

describe('authenticateToken — sucesso e contexto', () => {
  it('grava req.user da sessão, busca com bypassRls e chama next sob tenant', async () => {
    let storeDuringLookup: unknown;
    mocks.getSession.mockImplementation(async () => {
      storeDuringLookup = requestContext.getStore();
      return { user: USER };
    });
    const { req, res, next } = makeReqRes();
    let storeDuringNext: unknown;
    (next as ReturnType<typeof vi.fn>).mockImplementation(() => {
      storeDuringNext = requestContext.getStore();
    });

    await authenticateToken(req, res, next);

    expect(storeDuringLookup).toEqual({ bypassRls: true });
    const headers = mocks.getSession.mock.calls[0][0].headers as Headers;
    expect(headers.get('cookie')).toBe('session=abc');
    expect((req as AuthRequest).user).toEqual(USER);
    expect(next).toHaveBeenCalledTimes(1);
    expect(storeDuringNext).toEqual({
      tenantId: 'org-1',
      userId: 'user-1',
      role: 'GESTOR',
    });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('role ausente: req.user cai no fallback fail-closed UNVERIFIED', async () => {
    mocks.getSession.mockResolvedValue({ user: { ...USER, role: '' } });
    const { req, res, next } = makeReqRes();

    await authenticateToken(req, res, next);

    expect((req as AuthRequest).user.role).toBe('UNVERIFIED');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('role malformado: req.user e contexto caem no UNVERIFIED, sem coerção (FIX-AUTH-89)', async () => {
    // O fallback só cobria role falsy: ['ADMIN'], objeto com toString,
    // número/boolean truthy da sessão malformada propagavam para
    // req.user.role e para o contexto — e lookup por chave a jusante
    // (ex.: allowedActions[user.role]) coage ['ADMIN'] para 'ADMIN'.
    // As FIX-AUTH-71/85 fecharam a coerção nos consumidores canônicos;
    // a fonte (portão de sessão) seguia propagando fora da forma.
    for (const role of [['ADMIN'], { toString: () => 'ADMIN' }, 42, true, '   ']) {
      vi.clearAllMocks();
      mocks.getSession.mockResolvedValue({ user: { ...USER, role } });
      const { req, res, next } = makeReqRes();
      let storeDuringNext: unknown;
      (next as ReturnType<typeof vi.fn>).mockImplementation(() => {
        storeDuringNext = requestContext.getStore();
      });

      await authenticateToken(req, res, next);

      expect((req as AuthRequest).user.role).toBe('UNVERIFIED');
      expect(storeDuringNext).toEqual({
        tenantId: 'org-1',
        userId: 'user-1',
        role: 'UNVERIFIED',
      });
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    }
  });
});

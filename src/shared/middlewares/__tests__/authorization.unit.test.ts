import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requireTenant } from '../authorization.js';

// FIX-AUTH-51: mocks para exercitar a fiação de `req.db` e o ramo 500 sem
// Prisma/logger reais. O comportamento dos 2 casos originais não muda.
const { getTenantPrismaMock, loggerMock } = vi.hoisted(() => ({
  getTenantPrismaMock: vi.fn(),
  loggerMock: { warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../lib/tenant-prisma.js', () => ({
  getTenantPrisma: getTenantPrismaMock,
}));
vi.mock('../../../lib/logger.js', () => ({ logger: loggerMock }));

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
}

describe('Authorization Middlewares', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTenantPrismaMock.mockReturnValue({ tenantClient: true });
  });

  describe('requireTenant', () => {
    it('should call next if organizationId is present', () => {
      const req = { user: { organizationId: 'org-1' } } as unknown as Request;
      const res = {} as Response;
      const next = vi.fn();

      requireTenant(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it('should return 403 if organizationId is missing', () => {
      const req = { user: { id: 'user-1' } } as unknown as Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as Response;
      const next = vi.fn();

      requireTenant(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: 'FORBIDDEN',
        error: 'User is not associated with any tenant/organization.',
        retryable: false,
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 (not 403) if there is no authenticated user', () => {
      const req = {} as unknown as Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as Response;
      const next = vi.fn();

      requireTenant(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária.',
        retryable: false,
      });
      expect(next).not.toHaveBeenCalled();
    });

    // FIX-AUTH-51 — ramos não exercitados: sem usuário, org vazia, fiação
    // de `req.db` com o tenant certo e 500 genérico sem vazar o erro.
    it('retorna 403 sem usuário autenticado, sem montar db nem chamar next', () => {
      const req = {} as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'User is not associated with any tenant/organization.',
        retryable: false,
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 (not 403) if there is no authenticated user', () => {
      const req = {} as unknown as Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as Response;
      const next = vi.fn();

      requireTenant(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária.',
        retryable: false,
      });
      expect(getTenantPrismaMock).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    it('retorna 403 com organizationId vazio (string vazia não é tenant)', () => {
      const req = { user: { id: 'user-1', organizationId: '' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(getTenantPrismaMock).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    it('organizationId malformado: 403 sem montar db nem chamar next (FIX-AUTH-93)', () => {
      // A FIX-AUTH-70 fechou tenant só de espaços/não-string no
      // requireRole/enforceRole e a 88 no authenticateToken, mas o
      // requireTenant só testava falsy: '   ', ['org-1'], número/objeto
      // truthy de contexto parcial/malformado (mount sem o portão
      // canônico) iam para getTenantPrisma — no código real ele lança e
      // o usuário sem tenant válido recebia 500 em vez do 403
      // fail-closed, e a defesa em profundidade não negava por si.
      for (const organizationId of ['   ', ['org-1'], 42, true, {}, { toString: () => 'org-1' }]) {
        vi.clearAllMocks();
        getTenantPrismaMock.mockReturnValue({ tenantClient: true });
        const req = { user: { id: 'user-1', organizationId } } as unknown as Request & {
          db?: unknown;
        };
        const res = makeRes();
        const next = vi.fn();

        requireTenant(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          error: 'User is not associated with any tenant/organization.',
        });
        expect(getTenantPrismaMock).not.toHaveBeenCalled();
        expect(req.db).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
      }
    });

    it('monta req.db com o client do tenant da sessão e chama next', () => {
      const tenantClient = { tenantClient: 'org-42' };
      getTenantPrismaMock.mockReturnValue(tenantClient);
      const req = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request & {
        db?: unknown;
      };
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(getTenantPrismaMock).toHaveBeenCalledTimes(1);
      expect(getTenantPrismaMock).toHaveBeenCalledWith('org-42');
      expect(req.db).toBe(tenantClient);
      expect(res.status).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('logger que lança não impede o 403 nem o 500 do requireTenant (FIX-AUTH-94)', () => {
      // O logger era chamado antes da resposta nos dois ramos de negação:
      // se logger.warn/error lançasse (transporte/serialização quebrados),
      // a exceção propagava e o 403 fail-closed / 500 genérico nunca era
      // enviado. Mesma classe das FIX-AUTH-75/78/81/92.
      loggerMock.warn.mockImplementation(() => {
        throw new Error('logger quebrado');
      });
      const req403 = { user: { id: 'user-1' } } as unknown as Request;
      const res403 = makeRes();
      const next403 = vi.fn();

      requireTenant(req403, res403, next403);

      expect(res403.status).toHaveBeenCalledWith(403);
      expect(res403.json).toHaveBeenCalledWith({
        success: false,
        error: 'User is not associated with any tenant/organization.',
      });
      expect(next403).not.toHaveBeenCalled();

      vi.clearAllMocks();
      getTenantPrismaMock.mockImplementation(() => {
        throw new Error('falha ao montar client');
      });
      loggerMock.error.mockImplementation(() => {
        throw new Error('logger quebrado');
      });
      const req500 = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request;
      const res500 = makeRes();
      const next500 = vi.fn();

      requireTenant(req500, res500, next500);

      expect(res500.status).toHaveBeenCalledWith(500);
      expect(res500.json).toHaveBeenCalledWith({
        success: false,
        error: 'Internal Server Error.',
      });
      expect(next500).not.toHaveBeenCalled();
    });

    it('falha ao montar o client do tenant responde 500 genérico sem vazar o erro nem chamar next', () => {
      getTenantPrismaMock.mockImplementation(() => {
        throw new Error('connection string secreta do tenant');
      });
      const req = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Internal Server Error.',
      });
      expect(JSON.stringify((res.json as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
        'secreta',
      );
      expect(next).not.toHaveBeenCalled();
    });

    // FIX-AUTH-51 — ramos não exercitados: sem usuário, org vazia, fiação
    // de `req.db` com o tenant certo e 500 genérico sem vazar o erro.
    it('retorna 403 sem usuário autenticado, sem montar db nem chamar next', () => {
      const req = {} as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'User is not associated with any tenant/organization.',
      });
      expect(getTenantPrismaMock).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    it('retorna 403 com organizationId vazio (string vazia não é tenant)', () => {
      const req = { user: { id: 'user-1', organizationId: '' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(getTenantPrismaMock).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    it('organizationId malformado: 403 sem montar db nem chamar next (FIX-AUTH-93)', () => {
      // A FIX-AUTH-70 fechou tenant só de espaços/não-string no
      // requireRole/enforceRole e a 88 no authenticateToken, mas o
      // requireTenant só testava falsy: '   ', ['org-1'], número/objeto
      // truthy de contexto parcial/malformado (mount sem o portão
      // canônico) iam para getTenantPrisma — no código real ele lança e
      // o usuário sem tenant válido recebia 500 em vez do 403
      // fail-closed, e a defesa em profundidade não negava por si.
      for (const organizationId of ['   ', ['org-1'], 42, true, {}, { toString: () => 'org-1' }]) {
        vi.clearAllMocks();
        getTenantPrismaMock.mockReturnValue({ tenantClient: true });
        const req = { user: { id: 'user-1', organizationId } } as unknown as Request & {
          db?: unknown;
        };
        const res = makeRes();
        const next = vi.fn();

        requireTenant(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          error: 'User is not associated with any tenant/organization.',
        });
        expect(getTenantPrismaMock).not.toHaveBeenCalled();
        expect(req.db).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
      }
    });

    it('monta req.db com o client do tenant da sessão e chama next', () => {
      const tenantClient = { tenantClient: 'org-42' };
      getTenantPrismaMock.mockReturnValue(tenantClient);
      const req = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request & {
        db?: unknown;
      };
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(getTenantPrismaMock).toHaveBeenCalledTimes(1);
      expect(getTenantPrismaMock).toHaveBeenCalledWith('org-42');
      expect(req.db).toBe(tenantClient);
      expect(res.status).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('logger que lança não impede o 403 nem o 500 do requireTenant (FIX-AUTH-94)', () => {
      // O logger era chamado antes da resposta nos dois ramos de negação:
      // se logger.warn/error lançasse (transporte/serialização quebrados),
      // a exceção propagava e o 403 fail-closed / 500 genérico nunca era
      // enviado. Mesma classe das FIX-AUTH-75/78/81/92.
      loggerMock.warn.mockImplementation(() => {
        throw new Error('logger quebrado');
      });
      const req403 = { user: { id: 'user-1' } } as unknown as Request;
      const res403 = makeRes();
      const next403 = vi.fn();

      requireTenant(req403, res403, next403);

      expect(res403.status).toHaveBeenCalledWith(403);
      expect(res403.json).toHaveBeenCalledWith({
        success: false,
        error: 'User is not associated with any tenant/organization.',
      });
      expect(next403).not.toHaveBeenCalled();

      vi.clearAllMocks();
      getTenantPrismaMock.mockImplementation(() => {
        throw new Error('falha ao montar client');
      });
      loggerMock.error.mockImplementation(() => {
        throw new Error('logger quebrado');
      });
      const req500 = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request;
      const res500 = makeRes();
      const next500 = vi.fn();

      requireTenant(req500, res500, next500);

      expect(res500.status).toHaveBeenCalledWith(500);
      expect(res500.json).toHaveBeenCalledWith({
        success: false,
        error: 'Internal Server Error.',
      });
      expect(next500).not.toHaveBeenCalled();
    });

    it('falha ao montar o client do tenant responde 500 genérico sem vazar o erro nem chamar next', () => {
      getTenantPrismaMock.mockImplementation(() => {
        throw new Error('connection string secreta do tenant');
      });
      const req = { user: { id: 'user-1', organizationId: 'org-42' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      requireTenant(req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Internal Server Error.',
      });
      expect(JSON.stringify((res.json as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
        'secreta',
      );
      expect(next).not.toHaveBeenCalled();
    });
  });
});

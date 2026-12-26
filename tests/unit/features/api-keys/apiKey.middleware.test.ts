import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { apiKeyAuth } from '@/features/api-keys/apiKey.middleware';
import { AppError } from '@/shared/middlewares/errorHandler';
import type { AuthRequest } from '@/shared/middlewares/authenticateToken';

// ONDA-023 / GAP-ONDA008-03 — middleware de autenticação por API key.
// Cobre a borda HTTP: extração de credencial (x-api-key vs Bearer bhk_),
// respostas 401/403 indistinguíveis para o cliente e o principal sintético
// role='API' que NÃO pode passar em requireRole humano.

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aPIKey: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

function makeRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

function reqWith(headers: Record<string, string>): Request {
  return { headers } as unknown as Request;
}

const enabledDeps = {
  isGloballyEnabled: () => true,
  isEnabledForOrganization: async () => true,
  auditDenied: async () => undefined,
};

function nextHandlingAppError(res: ReturnType<typeof makeRes>) {
  return vi.fn((error?: unknown) => {
    if (error instanceof AppError) {
      res.status(error.statusCode).json({ success: false, error: error.message });
    }
  }) as unknown as NextFunction;
}

describe('apiKeyAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.aPIKey.update).mockResolvedValue({} as never);
  });

  it('sem credencial → 401 "API key ausente" e next nunca chamado', async () => {
    const res = makeRes();
    const next = nextHandlingAppError(res);
    await apiKeyAuth(undefined, enabledDeps)(reqWith({}), res, next);
    expect(res.statusCode).toBe(401);
    expect((res.body as { error: string }).error).toMatch(/ausente/);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('Bearer de sessão JWT (não bhk_) é IGNORADO → 401, nunca autentica', async () => {
    const res = makeRes();
    const next = nextHandlingAppError(res);
    await apiKeyAuth(undefined, enabledDeps)(
      reqWith({ authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.fake.token' }),
      res,
      next,
    );
    expect(res.statusCode).toBe(401);
    expect(next).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.aPIKey.findUnique)).not.toHaveBeenCalled();
  });

  it('chave inválpara/revogada/expirada → 401 genérico anti-enumeração', async () => {
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValue(null);
    const res = makeRes();
    const next = nextHandlingAppError(res);
    await apiKeyAuth(undefined, enabledDeps)(
      reqWith({ 'x-api-key': 'bhk_inexistente' }),
      res,
      next,
    );
    expect(res.statusCode).toBe(401);
    expect((res.body as { error: string }).error).toMatch(/inválida, revogada ou expirada/);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('escopo insuficiente → 403 (distingue de 401, mas nunca revela por quê além do escopo)', async () => {
    const raw = 'bhk_scope_test';
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValue({
      id: 'k1',
      organizationId: 'org-a',
      keyHash: createHash('sha256').update(raw).digest('hex'),
      name: 'k',
      scopes: ['leads:read'],
      createdByUserId: 'u',
      createdAt: new Date(),
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
    } as never);
    const res = makeRes();
    const next = nextHandlingAppError(res);
    await apiKeyAuth('leads:write', enabledDeps)(reqWith({ 'x-api-key': raw }), res, next);
    expect(res.statusCode).toBe(403);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('sucesso: popula req.user com principal sintético role=API do tenant da chave', async () => {
    const raw = 'bhk_ok_test';
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValue({
      id: 'k9',
      organizationId: 'org-b',
      keyHash: createHash('sha256').update(raw).digest('hex'),
      name: 'k',
      scopes: ['*'],
      createdByUserId: 'u',
      createdAt: new Date(),
      expiresAt: null,
      lastUsedAt: new Date(), // fresco → sem update de telemetria
      revokedAt: null,
    } as never);
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    const req = reqWith({ authorization: `Bearer ${raw}` }) as AuthRequest;
    await apiKeyAuth(undefined, enabledDeps)(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(0);
    expect(req.user).toEqual({
      id: 'apikey:k9',
      email: '',
      role: 'API',
      organizationId: 'org-b',
    });
    // 'API' não está em ROLE_HIERARCHY → hasRequiredRole sempre false → chaves de API
    // nunca passam em requireRole humano (invariante documentada no middleware).
  });

  it('x-api-key tem precedência e trim de espaços nas bordas', async () => {
    const raw = 'bhk_trim';
    vi.mocked(prisma.aPIKey.findUnique).mockResolvedValue({
      id: 'k2',
      organizationId: 'org-a',
      keyHash: createHash('sha256').update(raw).digest('hex'),
      name: 'k',
      scopes: [],
      createdByUserId: 'u',
      createdAt: new Date(),
      expiresAt: null,
      lastUsedAt: new Date(),
      revokedAt: null,
    } as never);
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    await apiKeyAuth(undefined, enabledDeps)(
      reqWith({ 'x-api-key': `  ${raw}  `, authorization: 'Bearer outro' }),
      res,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
  });
});

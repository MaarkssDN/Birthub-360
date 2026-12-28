import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiKeyAuth,
  resetApiKeyRateLimitForTests,
  type ApiKeyAuthDeps,
} from '@/features/api-keys/apiKey.middleware';
import type { ApiKeyVerification } from '@/features/api-keys/apiKey.service';
import { AppError } from '@/shared/middlewares/errorHandler';
import type { AuthRequest } from '@/shared/middlewares/authenticateToken';

// Correção Fila18 ord003 ID6 (99 Vito, lock FILA18-003-ID6-99) do teste
// anterior às travas L1/L2: injeta depsOverride (kill-switch global e flag
// da organização habilitados, verify/audit controlados), asserta a negação
// atual next(AppError) do envelope global em vez de res.statusCode/body,
// usa escopo explícito do catálogo ('leads:read'/'leads:write') em vez do
// curinga legado '*' inerte e exige next() sem argumento no sucesso
// (mata o verde falso do caso trim/precedência). Anti-enumeração mantida:
// inválida/revogada/expirada seguem indistinguíveis para o cliente.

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
  const res = { setHeader: vi.fn() };
  return res as unknown as Response;
}

function reqWith(headers: Record<string, string>): Request {
  return { headers, method: 'GET', baseUrl: '/api/v1', path: '/leads' } as unknown as Request;
}

const auditDenied = vi.fn(async () => undefined);

function deps(verify: ApiKeyAuthDeps['verify']): Partial<ApiKeyAuthDeps> {
  return {
    verify,
    isGloballyEnabled: () => true,
    isEnabledForOrganization: async () => true,
    auditDenied,
  };
}

function verified(scopes: string[], organizationId = 'org-a', id = 'k1'): ApiKeyVerification {
  return { key: { id, organizationId, scopes } };
}

function expectDenied(next: ReturnType<typeof vi.fn>, statusCode: number, message: RegExp) {
  expect(next).toHaveBeenCalledTimes(1);
  const err = next.mock.calls[0][0];
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).statusCode).toBe(statusCode);
  expect((err as AppError).message).toMatch(message);
}

describe('apiKeyAuth (travas L1/L2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiKeyRateLimitForTests();
  });

  it('sem credencial → next(AppError 401 "ausente"), verify não chamado', async () => {
    const verify = vi.fn(async () => verified(['leads:read']));
    const next = vi.fn();
    await apiKeyAuth(undefined, deps(verify))(reqWith({}), makeRes(), next as NextFunction);
    expectDenied(next, 401, /ausente/);
    expect(verify).not.toHaveBeenCalled();
  });

  it('Bearer de sessão JWT (não bhk_) é IGNORADO → 401, nunca autentica', async () => {
    const verify = vi.fn(async () => verified(['leads:read']));
    const next = vi.fn();
    await apiKeyAuth(undefined, deps(verify))(
      reqWith({ authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.fake.token' }),
      makeRes(),
      next as NextFunction,
    );
    expectDenied(next, 401, /ausente/);
    expect(verify).not.toHaveBeenCalled();
  });

  it('chave inválida/revogada/expirada → 401 genérico anti-enumeração', async () => {
    for (const denialReason of ['not_found', 'revoked', 'expired'] as const) {
      const verify = vi.fn(
        async (): Promise<ApiKeyVerification> => ({
          key: null,
          denialReason,
          deniedKey:
            denialReason === 'not_found' ? undefined : { id: 'k1', organizationId: 'org-a' },
        }),
      );
      const next = vi.fn();
      await apiKeyAuth(undefined, deps(verify))(
        reqWith({ 'x-api-key': 'bhk_inexistente' }),
        makeRes(),
        next as NextFunction,
      );
      expectDenied(next, 401, /inválida, revogada ou expirada/);
    }
  });

  it('escopo insuficiente → 403 (leads:read não concede leads:write)', async () => {
    const verify = vi.fn(async () => verified(['leads:read']));
    const next = vi.fn();
    await apiKeyAuth('leads:write', deps(verify))(
      reqWith({ 'x-api-key': 'bhk_scope_test' }),
      makeRes(),
      next as NextFunction,
    );
    expectDenied(next, 403, /sem permissão/);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'insufficient_scope', status: 403 }),
    );
  });

  it('curinga legado "*" é inerte → 403 mesmo com chave válida', async () => {
    const verify = vi.fn(async () => verified(['*']));
    const next = vi.fn();
    await apiKeyAuth('leads:read', deps(verify))(
      reqWith({ 'x-api-key': 'bhk_legacy' }),
      makeRes(),
      next as NextFunction,
    );
    expectDenied(next, 403, /sem permissão/);
  });

  it('kill-switch global desligado → 403 sem verificar a chave', async () => {
    const verify = vi.fn(async () => verified(['leads:read']));
    const next = vi.fn();
    await apiKeyAuth('leads:read', { ...deps(verify), isGloballyEnabled: () => false })(
      reqWith({ 'x-api-key': 'bhk_ok_test' }),
      makeRes(),
      next as NextFunction,
    );
    expectDenied(next, 403, /desativado/);
    expect(verify).not.toHaveBeenCalled();
  });

  it('flag da organização desligada → 403 auditado', async () => {
    const verify = vi.fn(async () => verified(['leads:read']));
    const next = vi.fn();
    await apiKeyAuth('leads:read', {
      ...deps(verify),
      isEnabledForOrganization: async () => false,
    })(reqWith({ 'x-api-key': 'bhk_ok_test' }), makeRes(), next as NextFunction);
    expectDenied(next, 403, /não habilitado/);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'organization_not_enabled', status: 403 }),
    );
  });

  it('sucesso: next() sem argumento e principal sintético role=API do tenant da chave', async () => {
    const verify = vi.fn(async () => verified(['leads:read'], 'org-b', 'k9'));
    const next = vi.fn();
    const req = reqWith({ authorization: 'Bearer bhk_ok_test' }) as AuthRequest;
    await apiKeyAuth('leads:read', deps(verify))(req, makeRes(), next as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual({
      id: 'apikey:k9',
      email: '',
      role: 'API',
      organizationId: 'org-b',
    });
  });

  it('x-api-key tem precedência e trim de espaços nas bordas', async () => {
    const verify = vi.fn(async () => verified(['leads:read'], 'org-a', 'k2'));
    const next = vi.fn();
    await apiKeyAuth('leads:read', deps(verify))(
      reqWith({ 'x-api-key': '  bhk_trim  ', authorization: 'Bearer outro' }),
      makeRes(),
      next as NextFunction,
    );
    expect(verify).toHaveBeenCalledWith('bhk_trim');
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });
});

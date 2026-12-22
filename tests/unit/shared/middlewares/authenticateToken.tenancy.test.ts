/**
 * R3 (G4 Silas, Nilo 13): prova que `req.user.organizationId` vem SOMENTE da sessão/credencial
 * validada no servidor — nunca de body, query, headers ou params controlados pelo cliente.
 *
 * Os controllers de Settings/Team confiam 100% em `AuthRequest.user.organizationId`; este teste
 * fecha a "outra porta" nos dois únicos middlewares que montam `AuthRequest.user`:
 *   - authenticateToken (sessão Better Auth)  — src/shared/middlewares/authenticateToken.ts
 *   - apiKeyAuth (API key)                    — src/features/api-keys/apiKey.middleware.ts
 * Dados 100% sintéticos; sem DB, sem rede (auth/serviço de chave mockados).
 */
import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSessionMock = vi.fn();

vi.mock('better-auth/node', () => ({
  fromNodeHeaders: (headers: unknown) => headers,
}));

vi.mock('@/lib/auth', () => ({
  auth: { api: { getSession: (...args: unknown[]) => getSessionMock(...args) } },
}));

vi.mock('@/config/access-policy', () => ({
  isAuthorizedLoginEmail: () => true,
  normalizeLoginEmail: (email: string) => email.trim().toLowerCase(),
}));

vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const verifyApiKeyMock = vi.fn();
vi.mock('@/features/api-keys/apiKey.service', () => ({
  verifyApiKey: (...args: unknown[]) => verifyApiKeyMock(...args),
  verifyApiKeyDetailed: async (...args: unknown[]) => {
    const key = await verifyApiKeyMock(...args);
    return key ? { status: 'valid', key } : { status: 'invalid' };
  },
  apiKeyMatchesScope: () => true,
}));

vi.mock('@/features/api-keys/apiKey.activation', () => ({
  isApiKeyAccessGloballyEnabled: () => true,
  isApiKeyAccessEnabledForOrganization: async () => true,
}));

import { apiKeyAuth } from '@/features/api-keys/apiKey.middleware';
import {
  type AuthRequest,
  authenticateToken,
} from '@/shared/middlewares/authenticateToken';

const SESSION_ORG = 'org-da-sessao';
const FORGED_ORG = 'org-forjada-pelo-cliente';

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

/** Request "malicioso": organizationId forjado em body, query, params e headers. */
function forgedRequest(extraHeaders: Record<string, string> = {}): Request {
  return {
    headers: {
      cookie: 'sessao-sintetica=1',
      'x-organization-id': FORGED_ORG,
      'x-tenant-id': FORGED_ORG,
      organizationid: FORGED_ORG,
      ...extraHeaders,
    },
    body: { organizationId: FORGED_ORG, user: { organizationId: FORGED_ORG } },
    query: { organizationId: FORGED_ORG },
    params: { organizationId: FORGED_ORG },
  } as unknown as Request;
}

describe('R3 — authenticateToken: organizationId só da sessão validada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('organizationId forjado em body/query/params/headers NÃO contamina req.user.organizationId', async () => {
    getSessionMock.mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'sintetico@example.test',
        role: 'ADMIN',
        organizationId: SESSION_ORG,
      },
    });
    const req = forgedRequest();
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await authenticateToken(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as AuthRequest).user.organizationId).toBe(SESSION_ORG);
    expect((req as unknown as AuthRequest).user.organizationId).not.toBe(FORGED_ORG);
    // o que foi mandado pelo cliente continua só como dado inerte do request — nunca vira identidade
    expect(JSON.stringify((req as unknown as AuthRequest).user)).not.toContain(FORGED_ORG);
  });

  it('sessão sem organização → 403 fail-closed, mesmo com organizationId forjado no payload (req.user não é montado)', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'user-2', email: 'sintetico@example.test', role: 'ADMIN', organizationId: null },
    });
    const req = forgedRequest();
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await authenticateToken(req, res, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect((req as unknown as { user?: unknown }).user).toBeUndefined();
  });

  it('sem sessão → 401, mesmo com organizationId forjado (req.user não é montado)', async () => {
    getSessionMock.mockResolvedValue(null);
    const req = forgedRequest();
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await authenticateToken(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
    expect((req as unknown as { user?: unknown }).user).toBeUndefined();
  });
});

describe('R3 — apiKeyAuth: organizationId só da chave validada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('organizationId forjado em body/query/headers NÃO contamina req.user.organizationId (vem da chave)', async () => {
    verifyApiKeyMock.mockResolvedValue({ id: 'k1', organizationId: 'org-da-chave', scopes: ['*'] });
    const req = forgedRequest({ 'x-api-key': 'bhk_sintetica' });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    await apiKeyAuth()(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as AuthRequest).user).toEqual({
      id: 'apikey:k1',
      email: '',
      role: 'API',
      organizationId: 'org-da-chave',
    });
  });
});

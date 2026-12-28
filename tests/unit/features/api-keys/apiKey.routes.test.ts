import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ONDA-023 P2 / PEND-173 — apiKey.routes.ts tinha 0% de cobertura: o service e o
// middleware já eram testados, mas a camada HTTP (validação Zod, resposta 201 com
// rawKey, auditoria API_KEY_CREATED/REVOKED, 404 cross-tenant) não. Estes testes
// montam o router real num app Express com supertest e mocks apenas nas bordas
// (service + AuditService) — nenhuma asserção enfraquecida, nenhum caminho pulado.

vi.mock('@/features/api-keys/apiKey.service', () => ({
  createApiKey: vi.fn(),
  listApiKeys: vi.fn(),
  revokeApiKey: vi.fn(),
}));

vi.mock('@/lib/audit/audit.service', () => ({
  AuditService: { log: vi.fn(async () => undefined) },
}));

import { apiKeyRoutes } from '@/features/api-keys/apiKey.routes';
import { createApiKey, listApiKeys, revokeApiKey } from '@/features/api-keys/apiKey.service';
import { AuditService } from '@/lib/audit/audit.service';
import type { AuthRequest } from '@/shared/middlewares/authenticateToken';

const ORG_A = 'org-a';
const USER = { id: 'user-1', email: 'admin@org-a.test', role: 'ADMIN', organizationId: ORG_A };

function buildApp(user: typeof USER = USER) {
  const app = express();
  app.use(express.json());
  // Mesmo contrato do mount real (src/bootstrap/routes.ts): authenticateToken +
  // requireTenant + requireRole(['ADMIN']) já rodaram — aqui só injetamos req.user.
  app.use((req, _res, next) => {
    (req as AuthRequest).user = user;
    next();
  });
  app.use('/api/api-keys', apiKeyRoutes);
  app.use(
    (
      err: { statusCode?: number; message: string; details?: unknown },
      _req: unknown,
      res: { status: (c: number) => { json: (b: unknown) => void } },
      _next: unknown,
    ) => {
      res
        .status(err.statusCode ?? 500)
        .json({ success: false, error: err.message, issues: err.details });
    },
  );
  return app;
}

const apiKeyRow = {
  id: 'key-1',
  name: 'ci-key',
  scopes: ['leads:read'],
  createdAt: new Date('2026-01-01T00:00:00Z'),
  expiresAt: null,
  lastUsedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/api-keys', () => {
  it('lista somente as chaves do tenant do usuário autenticado', async () => {
    vi.mocked(listApiKeys).mockResolvedValue([apiKeyRow] as never);
    const res = await request(buildApp()).get('/api/api-keys');
    expect(res.status).toBe(200);
    // res.body é JSON: Date chega serializado como string ISO — comparar com o
    // contrato HTTP real, não com o objeto Date do mock.
    expect(res.body.success).toBe(true);
    expect(res.body.keys).toEqual([{ ...apiKeyRow, createdAt: apiKeyRow.createdAt.toISOString() }]);
    expect(res.body.legacySummary).toBeDefined();
    expect(listApiKeys).toHaveBeenCalledTimes(1);
    expect(listApiKeys).toHaveBeenCalledWith(ORG_A);
  });

  it('propaga erro do service para o error handler (next(error))', async () => {
    vi.mocked(listApiKeys).mockRejectedValue(new Error('db down'));
    const res = await request(buildApp()).get('/api/api-keys');
    expect(res.status).toBe(500);
  });
});

describe('POST /api/api-keys — validação de payload', () => {
  it.each([
    ['body vazio', {}],
    ['name vazio', { name: '' }],
    ['name só com espaços (trim → min(1) falha)', { name: '   ' }],
    ['name acima de 80 chars', { name: 'x'.repeat(81) }],
    [
      'scopes acima de 30 itens',
      { name: 'k', scopes: Array.from({ length: 31 }, (_, i) => `s${i}`) },
    ],
    ['scope vazio dentro do array', { name: 'k', scopes: ['ok', '  '] }],
    ['expiresInDays acima de 3650', { name: 'k', expiresInDays: 3651 }],
    ['expiresInDays não inteiro', { name: 'k', expiresInDays: 1.5 }],
    ['expiresInDays zero/negativo', { name: 'k', expiresInDays: 0 }],
  ])('rejeita com 400 sem chamar o service: %s', async (_label, body) => {
    const res = await request(buildApp()).post('/api/api-keys').send(body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Payload inválido.');
    expect(res.body.issues).toBeDefined();
    expect(createApiKey).not.toHaveBeenCalled();
    expect(AuditService.log).not.toHaveBeenCalled();
  });
});

describe('POST /api/api-keys — emissão', () => {
  it('201: devolve key + rawKey uma única vez e audita API_KEY_CREATED sem vazar a chave', async () => {
    vi.mocked(createApiKey).mockResolvedValue({
      key: apiKeyRow,
      rawKey: 'bhk_raw_super_secreta',
    } as never);

    const res = await request(buildApp())
      .post('/api/api-keys')
      .send({ name: '  ci-key  ', scopes: ['leads:read'], expiresInDays: 30 });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.key).toEqual({
      ...apiKeyRow,
      createdAt: apiKeyRow.createdAt.toISOString(),
    });
    expect(res.body.rawKey).toBe('bhk_raw_super_secreta');

    // Payload vai ao service já trimado; organizationId/createdByUserId vêm do req.user,
    // nunca do body — impossível emitir chave para outro tenant via payload.
    expect(createApiKey).toHaveBeenCalledWith({
      organizationId: ORG_A,
      createdByUserId: 'user-1',
      name: 'ci-key',
      scopes: ['leads:read'],
      expiresInDays: 30,
    });

    expect(AuditService.log).toHaveBeenCalledTimes(1);
    const auditArg = vi.mocked(AuditService.log).mock.calls[0][0];
    expect(auditArg).toMatchObject({
      action: 'API_KEY_CREATED',
      entity: 'APIKey',
      entityId: 'key-1',
      actorId: 'user-1',
      tenantId: ORG_A,
      afterState: { name: 'ci-key', scopes: ['leads:read'] },
    });
    // A chave bruta e o hash NUNCA entram na trilha de auditoria.
    expect(JSON.stringify(auditArg)).not.toContain('bhk_raw_super_secreta');
  });

  it('expiresInDays ausente vira null (chave sem expiração)', async () => {
    vi.mocked(createApiKey).mockResolvedValue({ key: apiKeyRow, rawKey: 'bhk_x' } as never);
    const res = await request(buildApp())
      .post('/api/api-keys')
      .send({ name: 'k', scopes: ['leads:read'] });
    expect(res.status).toBe(201);
    expect(createApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: ['leads:read'], expiresInDays: null }),
    );
  });

  it('erro do service propaga para next(error) — 500, sem vazar rawKey', async () => {
    vi.mocked(createApiKey).mockRejectedValue(new Error('pg down'));
    const res = await request(buildApp())
      .post('/api/api-keys')
      .send({ name: 'k', scopes: ['leads:read'] });
    expect(res.status).toBe(500);
    expect(res.body.rawKey).toBeUndefined();
  });
});

describe('DELETE /api/api-keys/:id — revogação', () => {
  it('revogada: 200 + auditoria API_KEY_REVOKED com tenant do usuário', async () => {
    vi.mocked(revokeApiKey).mockResolvedValue(true);
    const res = await request(buildApp()).delete('/api/api-keys/key-1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    // O tenant vem SEMPRE de req.user — nunca do path/body (IDOR impossível na rota).
    expect(revokeApiKey).toHaveBeenCalledWith(ORG_A, 'key-1');
    expect(AuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'API_KEY_REVOKED',
        entity: 'APIKey',
        entityId: 'key-1',
        tenantId: ORG_A,
      }),
    );
  });

  it('não encontrada ou de outro tenant: 404 indistinguível + sem auditoria', async () => {
    // revokeApiKey já filtra por organizationId no where — chave de OUTRO tenant
    // retorna false aqui exatamente como uma chave inexistente (anti-enumeração).
    vi.mocked(revokeApiKey).mockResolvedValue(false);
    const res = await request(buildApp()).delete('/api/api-keys/key-de-outro-tenant');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(AuditService.log).not.toHaveBeenCalled();
  });

  it('erro do service propaga para next(error)', async () => {
    vi.mocked(revokeApiKey).mockRejectedValue(new Error('db down'));
    const res = await request(buildApp()).delete('/api/api-keys/key-1');
    expect(res.status).toBe(500);
  });
});

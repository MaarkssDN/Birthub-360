// Consulta ADMIN da trilha de auditoria apiKey: escopada à org da sessão,
// só ações apiKey, paginada com teto, sem hash/PII. Prisma é fake que aplica
// o `where` recebido — prova a fiação e a origem do tenant.

import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auditFindMany, auditCount } = vi.hoisted(() => ({
  auditFindMany: vi.fn(),
  auditCount: vi.fn(),
}));
vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    aPIKey: { findMany: vi.fn(async () => []) },
    featureFlag: { findUnique: vi.fn(async () => null) },
    auditLog: { findMany: auditFindMany, count: auditCount },
  },
}));
vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn(async () => undefined) },
}));

import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { summarizeApiKeyRecentActivity } from '../apiKey.audit.js';
import { apiKeyRoutes } from '../apiKey.routes.js';

interface Row {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  tenantId: string;
  details: string | null;
  timestamp: Date;
}

function row(partial: Partial<Row> & { id: string }): Row {
  return {
    action: 'API_KEY_ACCESS_DENIED',
    entity: 'APIKey',
    entityId: 'k1',
    actorId: 'apikey:k1',
    tenantId: 'org-a',
    details: JSON.stringify({
      afterState: {
        reason: 'revoked',
        requiredScope: 'leads:read',
        route: 'GET /api/v1/leads',
        status: 401,
      },
    }),
    timestamp: new Date('2026-12-13T00:00:00Z'),
    ...partial,
  };
}

const ROWS: Row[] = [
  row({ id: 'e-denied' }),
  row({
    id: 'e-write',
    action: 'API_KEY_WRITE',
    entity: 'Lead',
    entityId: 'lead-1',
    details: JSON.stringify({
      afterState: {
        scope: 'leads:write',
        route: 'POST /api/v1/leads',
        status: 201,
        idempotencyKeyHash: 'hash-nunca-expor',
      },
    }),
    timestamp: new Date('2026-12-13T01:00:00Z'),
  }),
  row({
    id: 'e-created',
    action: 'API_KEY_CREATED',
    actorId: 'admin-1',
    details: JSON.stringify({ afterState: { name: 'parceiro', scopes: ['leads:read'] } }),
    timestamp: new Date('2026-12-12T00:00:00Z'),
  }),
  row({ id: 'e-outra-org', tenantId: 'org-b' }),
  row({ id: 'e-login', action: 'LOGIN', entity: 'User', entityId: 'admin-1', actorId: 'admin-1' }),
];

function applyWhere(where: any): Row[] {
  return ROWS.filter((r) => {
    if (r.tenantId !== where.tenantId) return false;
    if (!where.action.in.includes(r.action)) return false;
    if (where.OR) {
      return where.OR.some(
        (cond: any) =>
          (cond.entity === r.entity && cond.entityId === r.entityId) || cond.actorId === r.actorId,
      );
    }
    return true;
  }).sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
}

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = {
      id: 'admin-1',
      email: '',
      role: req.headers['x-role'] ?? 'ADMIN',
      organizationId: req.headers['x-org'] ?? 'org-a',
    };
    next();
  });
  app.use('/api/api-keys', requireRole(['ADMIN']), apiKeyRoutes);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  auditFindMany
    .mockReset()
    .mockImplementation(async ({ where, take, skip }: any) =>
      applyWhere(where).slice(skip, skip + take),
    );
  auditCount.mockReset().mockImplementation(async ({ where }: any) => applyWhere(where).length);
});

describe('GET /api/api-keys/audit-events', () => {
  it('só org da sessão e só ações apiKey, desc, sem hash', async () => {
    const res = await request(buildApp()).get('/api/api-keys/audit-events');

    expect(res.status).toBe(200);
    expect(res.body.events.map((e: any) => e.id)).toEqual(['e-write', 'e-denied', 'e-created']);
    expect(res.body.pagination).toEqual({ limit: 20, offset: 0, total: 3, hasMore: false });
    expect(JSON.stringify(res.body)).not.toContain('hash-nunca-expor');
    expect(auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'org-a' }),
        take: 20,
        skip: 0,
      }),
    );
    const denied = res.body.events.find((e: any) => e.id === 'e-denied');
    expect(denied).toMatchObject({
      apiKeyId: 'k1',
      reason: 'revoked',
      scope: 'leads:read',
      route: 'GET /api/v1/leads',
      status: 401,
    });
    const created = res.body.events.find((e: any) => e.id === 'e-created');
    expect(created).toMatchObject({
      apiKeyId: 'k1',
      keyName: 'parceiro',
      keyScopes: ['leads:read'],
    });
  });

  it('paginação com teto: limit acima de 100 é 400, página seguinte via offset', async () => {
    const app = buildApp();
    const tooBig = await request(app).get('/api/api-keys/audit-events?limit=101');
    expect(tooBig.status).toBe(400);
    expect(tooBig.body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      error: 'Query inválida.',
    });
    expect((await request(app).get('/api/api-keys/audit-events?limit=0')).status).toBe(400);

    const page = await request(app).get('/api/api-keys/audit-events?limit=2&offset=2');
    expect(page.body.events.map((e: any) => e.id)).toEqual(['e-created']);
    expect(page.body.pagination).toEqual({ limit: 2, offset: 2, total: 3, hasMore: false });
  });

  it('filtros por ação e por apiKeyId (entidade e ator)', async () => {
    const app = buildApp();
    const denied = await request(app).get(
      '/api/api-keys/audit-events?action=API_KEY_ACCESS_DENIED',
    );
    expect(denied.body.events.map((e: any) => e.id)).toEqual(['e-denied']);
    expect((await request(app).get('/api/api-keys/audit-events?action=LOGIN')).status).toBe(400);

    const byKey = await request(app).get('/api/api-keys/audit-events?apiKeyId=k1');
    expect(byKey.body.events.map((e: any) => e.id)).toEqual(['e-write', 'e-denied', 'e-created']);
    const none = await request(app).get('/api/api-keys/audit-events?apiKeyId=outra');
    expect(none.body.events).toEqual([]);
    expect(none.body.pagination.total).toBe(0);
  });

  it('não colide com DELETE /:id e não-ADMIN é barrado pela montagem', async () => {
    const app = buildApp();
    expect((await request(app).get('/api/api-keys/audit-events')).status).toBe(200);
    const forbidden = await request(app).get('/api/api-keys/audit-events').set('x-role', 'GESTOR');
    expect(forbidden.status).toBe(403);
  });
});

describe('summarizeApiKeyRecentActivity', () => {
  const now = new Date('2026-12-13T00:00:00Z');
  const denied = (reason: unknown) => ({
    action: 'API_KEY_ACCESS_DENIED',
    details: JSON.stringify({ afterState: { reason, ipAddress: '10.0.0.1' } }),
  });
  const write = (scope: unknown) => ({
    action: 'API_KEY_WRITE',
    details: JSON.stringify({
      afterState: { scope, route: 'POST /api/v1/leads', idempotencyKeyHash: 'hash-nao-expor' },
    }),
  });

  it('uma consulta só: janela de 7 dias escopada à org, negações/escritas/criações/revogações', async () => {
    let received: any;
    const summary = await summarizeApiKeyRecentActivity('org-a', now, {
      findMany: async (args) => {
        received = args;
        return [
          denied('revoked'),
          denied('revoked'),
          denied('expired'),
          denied('insufficient_scope'),
          denied('organization_not_enabled'),
          denied('invalid'),
          denied('motivo-novo'),
          { action: 'API_KEY_ACCESS_DENIED', details: null },
          { action: 'API_KEY_ACCESS_DENIED', details: 'json-quebrado' },
          write('leads:write'),
          write('leads:write'),
          write('deals:write'),
          write('contacts:write'),
          { action: 'API_KEY_WRITE', details: null },
          { action: 'API_KEY_WRITE', details: 'json-quebrado' },
          {
            action: 'API_KEY_CREATED',
            details: JSON.stringify({ afterState: { name: 'parceiro' } }),
          },
          { action: 'API_KEY_CREATED', details: null },
          { action: 'API_KEY_CREATED', details: 'json-quebrado' },
          { action: 'API_KEY_REVOKED', details: null },
          { action: 'API_KEY_REVOKED', details: 'json-quebrado' },
        ];
      },
    });
    // Consulta única escopada: tenant da org, as 4 ações, desde 7 dias atrás.
    expect(received.where).toEqual({
      tenantId: 'org-a',
      action: {
        in: ['API_KEY_CREATED', 'API_KEY_REVOKED', 'API_KEY_ACCESS_DENIED', 'API_KEY_WRITE'],
      },
      timestamp: { gte: new Date('2026-12-06T00:00:00Z') },
    });
    expect(received.select).toEqual({ action: true, details: true });
    expect(summary).toEqual({
      deniedSummary: {
        windowDays: 7,
        total: 9,
        byReason: {
          revoked: 2,
          expired: 1,
          organization_not_enabled: 1,
          insufficient_scope: 1,
          invalid: 1,
          other: 3,
        },
      },
      writeSummary: {
        windowDays: 7,
        total: 6,
        byScope: { 'leads:write': 2, 'deals:write': 1, other: 3 },
      },
      lifecycleSummary: { windowDays: 7, created: 3, revoked: 2 },
    });
    expect(JSON.stringify(summary)).not.toContain('10.0.0.1');
    expect(JSON.stringify(summary)).not.toContain('hash-nao-expor');
  });

  it('zero sem eventos na janela', async () => {
    const summary = await summarizeApiKeyRecentActivity('org-vazia', now, {
      findMany: async () => [],
    });
    expect(summary.deniedSummary.total).toBe(0);
    expect(summary.writeSummary.total).toBe(0);
    expect(summary.lifecycleSummary).toEqual({ windowDays: 7, created: 0, revoked: 0 });
    expect(Object.values(summary.deniedSummary.byReason).every((n) => n === 0)).toBe(true);
    expect(Object.values(summary.writeSummary.byScope).every((n) => n === 0)).toBe(true);
  });
});

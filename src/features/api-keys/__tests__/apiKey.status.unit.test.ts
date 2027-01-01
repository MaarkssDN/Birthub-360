// Contrato de status de ativação p/ ADMIN: somente leitura, escopado à org
// da sessão, sem segredo/hash e sem ligar trava alguma. Prisma é fake
// org-escopado — prova a fiação e a origem do tenant.

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, findUnique, auditFindMany } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  auditFindMany: vi.fn(),
}));
vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    aPIKey: { findMany },
    featureFlag: { findUnique },
    auditLog: { findMany: auditFindMany },
  },
}));
vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn(async () => undefined) },
}));
vi.mock('../apiKey.activation.js', () => ({
  API_KEY_ACCESS_FLAG_KEY: 'API_KEY_ACCESS_ENABLED',
  isApiKeyAccessGloballyEnabled: (env: NodeJS.ProcessEnv = process.env) =>
    env.API_KEY_ACCESS_ENABLED === 'true',
  isApiKeyAccessEnabledForOrganization: async (organizationId: string) => {
    const row = await findUnique({
      where: { key: 'API_KEY_ACCESS_ENABLED' },
      include: { organizationOverrides: { where: { organizationId } } },
    });
    if (!row) return false;
    const override = row.organizationOverrides?.[0];
    return override ? override.enabled : row.enabled;
  },
}));

import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { apiKeyRoutes } from '../apiKey.routes.js';
import { getApiKeyActivationStatus, summarizeApiKeyScopes } from '../apiKey.status.js';

function flagRow(enabled: boolean, override: boolean | null) {
  return {
    key: 'API_KEY_ACCESS_ENABLED',
    enabled,
    organizationOverrides: override === null ? [] : [{ enabled: override }],
  };
}

function keyRow(
  id: string,
  scopes: string[],
  dates: { expiresAt?: Date | null; revokedAt?: Date | null } = {},
) {
  return {
    id,
    name: id,
    scopes,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    expiresAt: dates.expiresAt ?? null,
    lastUsedAt: null,
    revokedAt: dates.revokedAt ?? null,
    keyHash: 'segredo-nunca-expor',
  };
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

describe('GET /api/api-keys/activation-status', () => {
  const originalEnv = process.env.API_KEY_ACCESS_ENABLED;

  beforeEach(() => {
    findMany.mockReset();
    findUnique.mockReset();
    auditFindMany.mockReset();
    auditFindMany.mockResolvedValue([]);
    delete process.env.API_KEY_ACCESS_ENABLED;
  });

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.API_KEY_ACCESS_ENABLED;
    else process.env.API_KEY_ACCESS_ENABLED = originalEnv;
  });

  it('travas desligadas por padrão: efetivo false, catálogo sem webhooks concedível', async () => {
    findUnique.mockResolvedValue(flagRow(false, null));
    findMany.mockResolvedValue([keyRow('k1', []), keyRow('k2', ['leads:read'])]);

    const res = await request(buildApp()).get('/api/api-keys/activation-status');

    expect(res.status).toBe(200);
    expect(res.body.activation).toEqual({
      generatedAt: expect.any(String),
      globalKillSwitchEnabled: false,
      organizationFlagEnabled: false,
      effectiveEnabled: false,
      organizationFlagKey: 'API_KEY_ACCESS_ENABLED',
      scopes: {
        grantable: [
          'leads:read',
          'leads:write',
          'contacts:read',
          'deals:read',
          'deals:write',
          'reports:read',
        ],
        reserved: ['webhooks:manage'],
      },
      legacySummary: { total: 2, legacyInert: 1, revoked: 0 },
      expirationSummary: { windowDays: 30, expiringSoon: 0, expired: 0 },
      usageSummary: { windowDays: 90, neverUsed: 0, stale: 0 },
      deniedSummary: {
        windowDays: 7,
        total: 0,
        byReason: {
          revoked: 0,
          expired: 0,
          organization_not_enabled: 0,
          insufficient_scope: 0,
          invalid: 0,
          other: 0,
        },
      },
      writeSummary: {
        windowDays: 7,
        total: 0,
        byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
      },
      lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      // k1 legada inerte fora; k2 utilizável com leads:read.
      scopeSummary: {
        usableKeys: 1,
        oldestUsableCreatedAt: '2026-12-01T00:00:00.000Z',
        byScope: {
          'leads:read': 1,
          'leads:write': 0,
          'contacts:read': 0,
          'deals:read': 0,
          'deals:write': 0,
          'reports:read': 0,
        },
      },
    });
    // Carimbo da fotografia: ISO válido gerado nesta requisição.
    expect(Number.isNaN(Date.parse(res.body.activation.generatedAt))).toBe(false);
    expect(res.body.activation.scopes.grantable).not.toContain('webhooks:manage');
    expect(JSON.stringify(res.body)).not.toContain('segredo-nunca-expor');
    // Consultas escopadas à org da sessão.
    expect(findUnique).toHaveBeenCalledWith({
      where: { key: 'API_KEY_ACCESS_ENABLED' },
      include: { organizationOverrides: { where: { organizationId: 'org-a' } } },
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-a' },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('efetivo só com as duas travas ligadas; override da org vence o default', async () => {
    process.env.API_KEY_ACCESS_ENABLED = 'true';
    findUnique.mockResolvedValue(flagRow(false, true));
    findMany.mockResolvedValue([]);

    const on = await request(buildApp()).get('/api/api-keys/activation-status');
    expect(on.body.activation.globalKillSwitchEnabled).toBe(true);
    expect(on.body.activation.organizationFlagEnabled).toBe(true);
    expect(on.body.activation.effectiveEnabled).toBe(true);

    findUnique.mockResolvedValue(flagRow(true, false));
    const off = await request(buildApp()).get('/api/api-keys/activation-status');
    expect(off.body.activation.organizationFlagEnabled).toBe(false);
    expect(off.body.activation.effectiveEnabled).toBe(false);
  });

  it('org isolada: flag e resumo vêm da org da sessão, não de outra', async () => {
    findUnique.mockImplementation(async ({ include }: any) => {
      const org = include.organizationOverrides.where.organizationId;
      return org === 'org-b' ? flagRow(false, true) : flagRow(false, null);
    });
    findMany.mockImplementation(async ({ where }: any) =>
      where.organizationId === 'org-b'
        ? [
            keyRow('kb', ['*'], { expiresAt: new Date(Date.now() - 1000) }),
            keyRow('kb-revogada', ['leads:read'], { revokedAt: new Date() }),
          ]
        : [],
    );

    const a = await request(buildApp()).get('/api/api-keys/activation-status');
    expect(a.body.activation.organizationFlagEnabled).toBe(false);
    // Total exibido na UI/resumo é este legacySummary.total, isolado por org.
    expect(a.body.activation.legacySummary).toEqual({ total: 0, legacyInert: 0, revoked: 0 });
    expect(a.body.activation.legacySummary.total).toBe(0);
    expect(a.body.activation.expirationSummary).toEqual({
      windowDays: 30,
      expiringSoon: 0,
      expired: 0,
    });

    const b = await request(buildApp())
      .get('/api/api-keys/activation-status')
      .set('x-org', 'org-b');
    expect(b.body.activation.organizationFlagEnabled).toBe(true);
    // Revogada conta só na org dona: org-b tem 1, org-a segue 0.
    expect(b.body.activation.legacySummary).toEqual({ total: 2, legacyInert: 1, revoked: 1 });
    expect(b.body.activation.legacySummary.total).toBe(2);
    expect(b.body.activation.legacySummary.revoked).toBe(1);
    expect(b.body.activation.expirationSummary).toEqual({
      windowDays: 30,
      expiringSoon: 0,
      expired: 1,
    });
    // Legada expirada da org-b não entra no sem uso; org-a vazia idem.
    expect(a.body.activation.usageSummary).toEqual({ windowDays: 90, neverUsed: 0, stale: 0 });
    expect(b.body.activation.usageSummary).toEqual({ windowDays: 90, neverUsed: 0, stale: 0 });
    // Negações também escopadas: consulta com tenantId da org da sessão.
    expect(a.body.activation.deniedSummary.total).toBe(0);
    expect(a.body.activation.writeSummary.total).toBe(0);
    expect(a.body.activation.lifecycleSummary).toEqual({ windowDays: 7, created: 0, revoked: 0 });
    expect(b.body.activation.lifecycleSummary).toEqual({ windowDays: 7, created: 0, revoked: 0 });
    // Por escopo também isolado: org-a vazia, org-b só legada expirada.
    expect(a.body.activation.scopeSummary.usableKeys).toBe(0);
    expect(b.body.activation.scopeSummary.usableKeys).toBe(0);
    // Mais antiga também isolada: nenhuma utilizável datada nas duas orgs.
    expect(a.body.activation.scopeSummary.oldestUsableCreatedAt).toBeNull();
    expect(b.body.activation.scopeSummary.oldestUsableCreatedAt).toBeNull();
    expect(auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'org-b',
          action: {
            in: ['API_KEY_CREATED', 'API_KEY_REVOKED', 'API_KEY_ACCESS_DENIED', 'API_KEY_WRITE'],
          },
        }),
      }),
    );
  });

  it('não colide com DELETE /:id e não-ADMIN é barrado pela montagem', async () => {
    findUnique.mockResolvedValue(flagRow(false, null));
    findMany.mockResolvedValue([]);
    const app = buildApp();

    const status = await request(app).get('/api/api-keys/activation-status');
    expect(status.status).toBe(200);
    expect(status.body.activation).toBeDefined();

    const forbidden = await request(app)
      .get('/api/api-keys/activation-status')
      .set('x-role', 'GESTOR');
    expect(forbidden.status).toBe(403);
  });

  it('builder com deps injetadas: env/flag/lista sem tocar banco', async () => {
    const status = await getApiKeyActivationStatus('org-x', {
      env: { API_KEY_ACCESS_ENABLED: 'true' } as NodeJS.ProcessEnv,
      isOrganizationEnabled: async (org) => org === 'org-x',
      listKeys: async () => [{ scopes: ['webhooks:manage'] }],
      recentActivity: async () => ({
        deniedSummary: {
          windowDays: 7,
          total: 0,
          byReason: {
            revoked: 0,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 0,
            invalid: 0,
            other: 0,
          },
        },
        writeSummary: {
          windowDays: 7,
          total: 0,
          byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
        },
        lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      }),
    });
    expect(status.effectiveEnabled).toBe(true);
    expect(status.legacySummary).toEqual({ total: 1, legacyInert: 1, revoked: 0 });
    expect(status.scopeSummary).toEqual({
      usableKeys: 0,
      oldestUsableCreatedAt: null,
      byScope: {
        'leads:read': 0,
        'leads:write': 0,
        'contacts:read': 0,
        'deals:read': 0,
        'deals:write': 0,
        'reports:read': 0,
      },
    });
  });

  it('expiração: janela de 30 dias com limite incluso, revogada fora, expirada separada', async () => {
    const now = new Date('2026-12-13T00:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(now.getTime() + days * day);
    const status = await getApiKeyActivationStatus('org-x', {
      isOrganizationEnabled: async () => false,
      now: () => now,
      recentActivity: async () => ({
        deniedSummary: {
          windowDays: 7,
          total: 0,
          byReason: {
            revoked: 0,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 0,
            invalid: 0,
            other: 0,
          },
        },
        writeSummary: {
          windowDays: 7,
          total: 0,
          byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
        },
        lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      }),
      listKeys: async () => [
        { scopes: ['leads:read'], expiresAt: at(1) }, // dentro
        { scopes: ['leads:read'], expiresAt: at(30) }, // limite incluso
        { scopes: ['leads:read'], expiresAt: at(31) }, // fora
        { scopes: ['leads:read'], expiresAt: at(0) }, // expirada (<= agora)
        { scopes: ['leads:read'], expiresAt: at(-10) }, // expirada
        { scopes: ['leads:read'], expiresAt: at(5), revokedAt: at(-1) }, // revogada não conta
        { scopes: ['leads:read'], expiresAt: at(-5), revokedAt: at(-1) }, // idem
        { scopes: ['leads:read'], expiresAt: null }, // sem expiração
      ],
    });
    expect(status.expirationSummary).toEqual({ windowDays: 30, expiringSoon: 2, expired: 2 });
  });

  it('sem uso: janela de 90 dias estrita, só utilizáveis, chave nova fora', async () => {
    const now = new Date('2026-12-13T00:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(now.getTime() + days * day);
    const usable = ['leads:read'];
    const status = await getApiKeyActivationStatus('org-x', {
      isOrganizationEnabled: async () => false,
      now: () => now,
      recentActivity: async () => ({
        deniedSummary: {
          windowDays: 7,
          total: 0,
          byReason: {
            revoked: 0,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 0,
            invalid: 0,
            other: 0,
          },
        },
        writeSummary: {
          windowDays: 7,
          total: 0,
          byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
        },
        lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      }),
      listKeys: async () => [
        { scopes: usable, createdAt: at(-91), lastUsedAt: null }, // nunca usada antiga
        { scopes: usable, createdAt: at(-90), lastUsedAt: null }, // limite estrito: fora
        { scopes: usable, createdAt: at(-1), lastUsedAt: null }, // nova sem uso: fora
        { scopes: usable, createdAt: at(-200), lastUsedAt: at(-91) }, // stale
        { scopes: usable, createdAt: at(-200), lastUsedAt: at(-90) }, // limite estrito: fora
        { scopes: usable, createdAt: at(-200), lastUsedAt: at(-1) }, // uso recente: fora
        { scopes: usable, createdAt: at(-200), lastUsedAt: null, revokedAt: at(-1) }, // revogada
        { scopes: usable, createdAt: at(-200), lastUsedAt: at(-100), revokedAt: at(-1) }, // idem
        { scopes: usable, createdAt: at(-200), lastUsedAt: null, expiresAt: at(-1) }, // expirada
        { scopes: [], createdAt: at(-200), lastUsedAt: null }, // legada inerte
        { scopes: ['*'], createdAt: at(-200), lastUsedAt: at(-100) }, // legada inerte
        { scopes: usable, createdAt: 'data-invalida', lastUsedAt: null }, // não finge criação
      ],
    });
    expect(status.usageSummary).toEqual({ windowDays: 90, neverUsed: 1, stale: 1 });
  });

  it('por escopo: só utilizáveis, multi-escopo conta nos dois, reservado fora', async () => {
    const now = new Date('2026-12-13T00:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(now.getTime() + days * day);
    const status = await getApiKeyActivationStatus('org-x', {
      isOrganizationEnabled: async () => false,
      now: () => now,
      recentActivity: async () => ({
        deniedSummary: {
          windowDays: 7,
          total: 0,
          byReason: {
            revoked: 0,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 0,
            invalid: 0,
            other: 0,
          },
        },
        writeSummary: {
          windowDays: 7,
          total: 0,
          byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
        },
        lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      }),
      listKeys: async () => [
        { scopes: ['leads:read', 'deals:read'], createdAt: at(-40) }, // multi: conta nos dois
        { scopes: ['leads:read', 'leads:read'], createdAt: at(-10) }, // duplicado: conta uma vez
        { scopes: ['leads:write', 'webhooks:manage', '*'] }, // mista: só o concedível
        { scopes: ['reports:read'], createdAt: at(-400), revokedAt: at(-1) }, // revogada fora
        { scopes: ['contacts:read'], createdAt: at(-300), expiresAt: at(0) }, // expirada fora
        { scopes: ['deals:write'], expiresAt: at(10) }, // utilizável expirando
        { scopes: [], createdAt: at(-500) }, // legada inerte fora
        { scopes: ['webhooks:manage'] }, // só reservado: inerte, fora
      ],
    });
    expect(status.scopeSummary).toEqual({
      usableKeys: 4,
      // Mais antiga entre utilizáveis (at(-40)); revogada/expirada/legada
      // mais velhas não entram, e utilizável sem data é ignorada.
      oldestUsableCreatedAt: at(-40).toISOString(),
      byScope: {
        'leads:read': 2,
        'leads:write': 1,
        'contacts:read': 0,
        'deals:read': 1,
        'deals:write': 1,
        'reports:read': 0,
      },
    });
    expect(status.scopeSummary.byScope).not.toHaveProperty('webhooks:manage');
  });

  it('mais antiga: data inválida ignorada e null sem utilizável datada', () => {
    const now = new Date('2026-12-13T00:00:00Z');
    // Utilizável com data inválida conta nas contagens, mas não finge idade.
    const invalidOnly = summarizeApiKeyScopes(
      [{ scopes: ['leads:read'], createdAt: 'data-invalida' }],
      now,
    );
    expect(invalidOnly.usableKeys).toBe(1);
    expect(invalidOnly.oldestUsableCreatedAt).toBeNull();
    expect(summarizeApiKeyScopes([], now).oldestUsableCreatedAt).toBeNull();
  });

  it('generatedAt: mesmo relógio injetado das janelas e da atividade recente', async () => {
    const now = new Date('2026-12-13T08:42:00.000Z');
    let activityNow: Date | null = null;
    const status = await getApiKeyActivationStatus('org-x', {
      isOrganizationEnabled: async () => false,
      now: () => now,
      recentActivity: async (_org, activityAt) => {
        activityNow = activityAt;
        return {
          deniedSummary: {
            windowDays: 7,
            total: 0,
            byReason: {
              revoked: 0,
              expired: 0,
              organization_not_enabled: 0,
              insufficient_scope: 0,
              invalid: 0,
              other: 0,
            },
          },
          writeSummary: {
            windowDays: 7,
            total: 0,
            byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
          },
          lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
        };
      },
      // Expira exatamente no instante injetado: conta expirada (<= agora),
      // provando que a janela usa o mesmo `now` do carimbo.
      listKeys: async () => [{ scopes: ['leads:read'], expiresAt: now }],
    });
    expect(status.generatedAt).toBe('2026-12-13T08:42:00.000Z');
    expect(activityNow).toBe(now);
    expect(status.expirationSummary).toEqual({ windowDays: 30, expiringSoon: 0, expired: 1 });
  });
});

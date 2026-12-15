// Testes da superfície /api/v1 por API key (lotes L1+L2+L3, spec do Ciro
// 20) e do R25. Dependências do middleware são injetadas
// (verify/flags/auditoria); controllers/use cases são fakes org-escopados
// via mock do container — o que se prova aqui é a fiação: organização vem
// só da chave, travas negam na ordem certa e recurso de outra org responde
// 404 sem vazar existência. A consulta real org-escopada é dos
// controllers/use cases existentes, fora desta prova.

import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/prisma.js', () => ({ prisma: { aPIKey: {}, featureFlag: {} } }));
vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn(async () => undefined) },
}));
vi.mock('../../../lib/security/auditLog.middleware.js', () => ({
  auditAccessMiddleware: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

// Controllers fake: honram o organizationId do principal, como os reais.
const leadsByOrg: Record<string, Array<{ id: string; organizationId: string }>> = {
  'org-a': [{ id: 'lead-a', organizationId: 'org-a' }],
  'org-b': [{ id: 'lead-b', organizationId: 'org-b' }],
};
const contactsByOrg: Record<string, Array<{ id: string; organizationId: string }>> = {
  'org-a': [{ id: 'contact-a', organizationId: 'org-a' }],
  'org-b': [{ id: 'contact-b', organizationId: 'org-b' }],
};
const dealsByOrg: Record<string, Array<{ id: string; organizationId: string; funnel: string }>> = {
  'org-a': [{ id: 'deal-a', organizationId: 'org-a', funnel: 'Negocio' }],
  'org-b': [{ id: 'deal-b', organizationId: 'org-b', funnel: 'Negocio' }],
};
const dealItemsByLead: Record<string, Array<{ id: string; leadId: string }>> = {
  'deal-a': [{ id: 'item-a', leadId: 'deal-a' }],
  'deal-b': [{ id: 'item-b', leadId: 'deal-b' }],
};
const writeEffects = { createLead: 0, updateLead: 0, addDealItem: 0, moveRecord: 0 };
vi.mock('../../../shared/di/container.js', () => ({
  container: {
    resolve: (name: string) => {
      if (name === 'LeadController') {
        return {
          createLead: (req: any, res: any) => {
            writeEffects.createLead++;
            return res.status(201).json({
              success: true,
              data: { id: 'lead-new', organizationId: req.user.organizationId },
            });
          },
          updateLead: (req: any, res: any) => {
            writeEffects.updateLead++;
            return res.json({
              success: true,
              data: { id: req.params.id, organizationId: req.user.organizationId },
            });
          },
          getLeads: (req: any, res: any) =>
            res.json({ success: true, data: leadsByOrg[req.user.organizationId] ?? [] }),
          getLeadById: (req: any, res: any) => {
            const lead = (leadsByOrg[req.user.organizationId] ?? []).find(
              (l) => l.id === req.params.id,
            );
            if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });
            return res.json({ success: true, data: lead });
          },
        };
      }
      if (name === 'LeadUseCases') {
        return {
          findLeads: async (
            org: string,
            _status: unknown,
            page: number,
            limit: number,
            funnel: string,
          ) => ({
            data: (dealsByOrg[org] ?? []).filter((d) => d.funnel === funnel),
            meta: { page, limit, funnel },
          }),
          findLeadById: async (org: string, id: string) =>
            [...(leadsByOrg[org] ?? []), ...(dealsByOrg[org] ?? [])].find((d) => d.id === id) ??
            null,
        };
      }
      if (name === 'Crm360Controller') {
        return {
          getDealItems: (req: any, res: any) =>
            res.json({ success: true, data: dealItemsByLead[req.params.leadId] ?? [] }),
          addDealItem: (req: any, res: any) => {
            writeEffects.addDealItem++;
            return res
              .status(201)
              .json({ success: true, data: { id: 'item-new', leadId: req.params.leadId } });
          },
          moveRecord: (req: any, res: any) => {
            writeEffects.moveRecord++;
            return res.json({
              success: true,
              data: { id: req.params.id, stageId: req.body.stageId },
            });
          },
        };
      }
      if (name === 'AnalyticsController') {
        const aggregate = (kind: string) => (req: any, res: any) =>
          res.json({ success: true, data: { kind, organizationId: req.user.organizationId } });
        return {
          getOverview: aggregate('overview'),
          getDashboard: aggregate('dashboard'),
          getSalesSummary: aggregate('sales-summary'),
          getCohort: aggregate('cohort'),
        };
      }
      return {
        getContacts: (req: any, res: any) =>
          res.json({ success: true, data: contactsByOrg[req.user.organizationId] ?? [] }),
        getContactById: (req: any, res: any) => {
          const contact = (contactsByOrg[req.user.organizationId] ?? []).find(
            (c) => c.id === req.params.id,
          );
          if (!contact) {
            return res.status(404).json({ success: false, error: 'Contact not found' });
          }
          return res.json({ success: true, data: contact });
        },
      };
    },
  },
}));

import { errorHandler } from '../../../shared/middlewares/errorHandler.js';
import { UsageUseCases } from '../../billing/application/UsageUseCases.js';
import type { UsageRepository } from '../../billing/domain/Usage.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { __resetIdempotencyStoreForTests } from '../../../shared/middlewares/idempotencyKey.js';
import {
  type ApiKeyAuthDeps,
  apiKeyAuth,
  apiKeyAuthByMethod,
  resetApiKeyRateLimitForTests,
} from '../apiKey.middleware.js';
import type { ApiKeyVerification } from '../apiKey.service.js';
import {
  apiKeyV1ContactRoutes,
  apiKeyV1DealRoutes,
  apiKeyV1LeadRoutes,
  apiKeyV1ReportRoutes,
} from '../apiKeyV1.routes.js';
import {
  isApiKeyAccessGloballyEnabled,
  isApiKeyWriteGloballyEnabled,
} from '../apiKey.activation.js';
import { API_KEY_SCOPES } from '../apiKey.scopes.js';
import { FEATURE_FLAG_REGISTRY } from '../../feature-flags/domain/FeatureFlag.js';

const KEY_A = 'bhk_chave-org-a';
const KEY_B = 'bhk_chave-org-b';
const KEY_DEALS = 'bhk_chave-deals-reports-org-a';
const KEY_REVOKED = 'bhk_chave-revogada';
const KEY_EXPIRED = 'bhk_chave-expirada';
const KEY_NO_SCOPE = 'bhk_chave-sem-escopo';
const KEY_LEADS_WRITE = 'bhk_chave-leads-write-org-a';
const KEY_DEALS_WRITE = 'bhk_chave-deals-write-org-a';

function fakeVerify(rawKey: string): Promise<ApiKeyVerification> {
  switch (rawKey) {
    case KEY_A:
      return Promise.resolve({
        key: { id: 'key-a', organizationId: 'org-a', scopes: ['leads:read', 'contacts:read'] },
      });
    case KEY_B:
      return Promise.resolve({
        key: { id: 'key-b', organizationId: 'org-b', scopes: ['leads:read'] },
      });
    case KEY_DEALS:
      return Promise.resolve({
        key: { id: 'key-deals', organizationId: 'org-a', scopes: ['deals:read', 'reports:read'] },
      });
    case KEY_REVOKED:
      return Promise.resolve({
        key: null,
        denialReason: 'revoked',
        deniedKey: { id: 'key-revoked', organizationId: 'org-a' },
      });
    case KEY_EXPIRED:
      return Promise.resolve({
        key: null,
        denialReason: 'expired',
        deniedKey: { id: 'key-expired', organizationId: 'org-a' },
      });
    case KEY_LEADS_WRITE:
      return Promise.resolve({
        key: { id: 'key-leads-write', organizationId: 'org-a', scopes: ['leads:write'] },
      });
    case KEY_DEALS_WRITE:
      return Promise.resolve({
        key: { id: 'key-deals-write', organizationId: 'org-a', scopes: ['deals:write'] },
      });
    case KEY_NO_SCOPE:
      return Promise.resolve({
        key: { id: 'key-no-scope', organizationId: 'org-a', scopes: [] },
      });
    default:
      return Promise.resolve({ key: null, denialReason: 'not_found' });
  }
}

function buildApp(overrides: Partial<ApiKeyAuthDeps> = {}) {
  const auditDenied = vi.fn(async () => undefined);
  const deps: Partial<ApiKeyAuthDeps> = {
    verify: fakeVerify,
    isGloballyEnabled: () => true,
    isEnabledForOrganization: async () => true,
    // Terceira trava (so escrita): os testes L4/R2 anteriores provam o comportamento
    // COM a escrita liberada; aqui ela e ligada so no harness. O default real
    // (desligado) e provado no bloco "trava de escrita" no fim do arquivo.
    isWriteEnabled: () => true,
    auditDenied,
    rateLimit: { windowMs: 60_000, maxPerKey: 300, maxPerOrganization: 1_000 },
    ...overrides,
  };
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/leads',
    apiKeyAuthByMethod({ GET: 'leads:read', POST: 'leads:write', PUT: 'leads:write' }, deps),
    apiKeyV1LeadRoutes,
  );
  app.use('/api/v1/contacts', apiKeyAuth('contacts:read', deps), apiKeyV1ContactRoutes);
  app.use(
    '/api/v1/deals',
    apiKeyAuthByMethod({ GET: 'deals:read', POST: 'deals:write', PUT: 'deals:write' }, deps),
    apiKeyV1DealRoutes,
  );
  app.use('/api/v1/reports', apiKeyAuth('reports:read', deps), apiKeyV1ReportRoutes);
  app.use(errorHandler);
  return { app, auditDenied };
}

beforeEach(() => {
  resetApiKeyRateLimitForTests();
  __resetIdempotencyStoreForTests();
  writeEffects.createLead = 0;
  writeEffects.updateLead = 0;
  writeEffects.addDealItem = 0;
  writeEffects.moveRecord = 0;
  vi.mocked(AuditService.log).mockClear();
});

describe('apiKeyAuth /api/v1 (L1+L2)', () => {
  it('lista só leads da organização da chave', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_A);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ id: 'lead-a', organizationId: 'org-a' }]);
  });

  it('isolamento: chave da org A não lê lead da org B (404, sem vazar existência)', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/v1/leads/lead-b').set('x-api-key', KEY_A);
    expect(res.status).toBe(404);
    const own = await request(app).get('/api/v1/leads/lead-a').set('x-api-key', KEY_A);
    expect(own.status).toBe(200);
  });

  it('isolamento: chave da org B não lê contato da org A e nem tem o escopo', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/v1/contacts/contact-a').set('x-api-key', KEY_B);
    expect(res.status).toBe(403);
  });

  it('organizationId forjado na query é rejeitado (400), nunca obedecido', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .get('/api/v1/leads?organizationId=org-b')
      .set('x-api-key', KEY_A);
    expect(res.status).toBe(400);
  });

  it('chave revogada → 401 com auditoria de negação', async () => {
    const { app, auditDenied } = buildApp();
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_REVOKED);
    expect(res.status).toBe(401);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ apiKeyId: 'key-revoked', reason: 'revoked', status: 401 }),
    );
  });

  it('chave expirada → 401 indistinguível, auditoria registra expired', async () => {
    const { app, auditDenied } = buildApp();
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_EXPIRED);
    expect(res.status).toBe(401);
    expect(res.body.error).toContain('inválida, revogada ou expirada');
    // Envelope RFC 7807 da casa, sem vazar o motivo interno (expired).
    expect(res.body).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
      status: 401,
      title: res.body.error,
      detail: res.body.error,
      instance: '/api/v1/leads',
    });
    expect(JSON.stringify(res.body)).not.toContain('expired');
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ apiKeyId: 'key-expired', reason: 'expired', status: 401 }),
    );
  });

  it('chave ausente ou inexistente → 401 sem auditoria atribuível', async () => {
    const { app, auditDenied } = buildApp();
    expect((await request(app).get('/api/v1/leads')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/leads').set('x-api-key', 'bhk_nao-existe')).status,
    ).toBe(401);
    expect(auditDenied).not.toHaveBeenCalled();
  });

  it('escopo ausente na chave → 403 com auditoria', async () => {
    const { app, auditDenied } = buildApp();
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_NO_SCOPE);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 'FORBIDDEN', status: 403 });
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'insufficient_scope', requiredScope: 'leads:read' }),
    );
  });

  it('kill switch global desligado → 403 mesmo com chave válida', async () => {
    const { app } = buildApp({ isGloballyEnabled: () => false });
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_A);
    expect(res.status).toBe(403);
  });

  it('organização não habilitada → 403 com auditoria', async () => {
    const { app, auditDenied } = buildApp({
      isEnabledForOrganization: async (org) => org !== 'org-a',
    });
    const res = await request(app).get('/api/v1/leads').set('x-api-key', KEY_A);
    expect(res.status).toBe(403);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'organization_not_enabled', organizationId: 'org-a' }),
    );
  });

  it('rate limit por chave → 429 com Retry-After', async () => {
    const { app } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 2, maxPerOrganization: 1_000 },
    });
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
    const third = await request(app).get('/api/v1/leads').set('x-api-key', KEY_A);
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.body).toMatchObject({ success: false, code: 'RATE_LIMITED', status: 429 });
    expect(third.body.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('rate limit por organização soma as chaves da org', async () => {
    const { app } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 300, maxPerOrganization: 1 },
    });
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
    expect((await request(app).get('/api/v1/contacts').set('x-api-key', KEY_A)).status).toBe(429);
  });
});

describe('apiKeyAuth /api/v1 deals+reports (L3)', () => {
  it('lista só deals da organização da chave, funil Negocio forçado', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .get('/api/v1/deals?funnel=Lead&limit=9999')
      .set('x-api-key', KEY_DEALS);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ id: 'deal-a', organizationId: 'org-a', funnel: 'Negocio' }]);
    expect(res.body.meta.funnel).toBe('Negocio');
    expect(res.body.meta.limit).toBeLessThanOrEqual(200);
  });

  it('isolamento: itens de deal da org B via chave da org A → 404', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/v1/deals/deal-b/items').set('x-api-key', KEY_DEALS);
    expect(res.status).toBe(404);
    const own = await request(app).get('/api/v1/deals/deal-a/items').set('x-api-key', KEY_DEALS);
    expect(own.status).toBe(200);
    expect(own.body.data).toEqual([{ id: 'item-a', leadId: 'deal-a' }]);
  });

  it('escopo cruzado: leads:read não lê deals/reports e deals:read não lê leads', async () => {
    const { app, auditDenied } = buildApp();
    expect((await request(app).get('/api/v1/deals').set('x-api-key', KEY_A)).status).toBe(403);
    expect(
      (await request(app).get('/api/v1/reports/overview').set('x-api-key', KEY_A)).status,
    ).toBe(403);
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_DEALS)).status).toBe(403);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'insufficient_scope', requiredScope: 'deals:read' }),
    );
  });

  it('reports devolve agregados só da organização da chave', async () => {
    const { app } = buildApp();
    for (const kind of ['overview', 'dashboard', 'sales-summary', 'cohort']) {
      const res = await request(app).get(`/api/v1/reports/${kind}`).set('x-api-key', KEY_DEALS);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ kind, organizationId: 'org-a' });
    }
    const forged = await request(app)
      .get('/api/v1/reports/overview?organizationId=org-b')
      .set('x-api-key', KEY_DEALS);
    expect(forged.status).toBe(400);
  });

  it('travas desligadas negam deals e reports (montar não ativa)', async () => {
    const killOff = buildApp({ isGloballyEnabled: () => false });
    expect(
      (await request(killOff.app).get('/api/v1/deals').set('x-api-key', KEY_DEALS)).status,
    ).toBe(403);
    expect(
      (await request(killOff.app).get('/api/v1/reports/cohort').set('x-api-key', KEY_DEALS)).status,
    ).toBe(403);
    const orgOff = buildApp({ isEnabledForOrganization: async () => false });
    expect(
      (await request(orgOff.app).get('/api/v1/reports/dashboard').set('x-api-key', KEY_DEALS))
        .status,
    ).toBe(403);
  });
});

describe('R25 — resumo de uso do tenant sem contagem global', () => {
  it('summary não inclui unattributedCalls e só consulta a própria org', async () => {
    const seenOrgs: string[] = [];
    const repo: UsageRepository = {
      groupByDay: async (org) => {
        seenOrgs.push(org);
        const today = new Date();
        const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        return [{ day, tokens: 10, cost: 0.1, calls: 2 }];
      },
      findLogsSince: async (org) => {
        seenOrgs.push(org);
        return [];
      },
      groupByModel: async (org) => {
        seenOrgs.push(org);
        return [{ model: 'm', tokens: 10, cost: 0.1, calls: 2, avgLatencyMs: 5 }];
      },
      groupByPrompt: async (org) => {
        seenOrgs.push(org);
        return [];
      },
      sumCostSince: async (org) => {
        seenOrgs.push(org);
        return 0.1;
      },
    };
    const summary = await new UsageUseCases(repo).summary('org-a', 30);
    expect(summary).not.toHaveProperty('unattributedCalls');
    expect(summary.totalCalls).toBe(2);
    expect(seenOrgs.every((org) => org === 'org-a')).toBe(true);
  });
});

describe('apiKeyAuth /api/v1 escrita (L4)', () => {
  const idem = { 'x-idempotency-key': 'idem-1' };

  it('POST leads na própria org → 201 com auditoria API_KEY_WRITE', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idem)
      .send({ title: 'Lead API' });
    expect(res.status).toBe(201);
    expect(res.body.data.organizationId).toBe('org-a');
    expect(writeEffects.createLead).toBe(1);
    expect(AuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'API_KEY_WRITE',
        entity: 'Lead',
        entityId: 'lead-new',
        actorId: 'apikey:key-leads-write',
        tenantId: 'org-a',
      }),
    );
  });

  it('idempotência: mesma chave+payload repete resposta sem novo efeito nem nova auditoria', async () => {
    const { app } = buildApp();
    const first = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idem)
      .send({ title: 'Lead API' });
    const replay = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idem)
      .send({ title: 'Lead API' });
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(writeEffects.createLead).toBe(1);
    expect(vi.mocked(AuditService.log)).toHaveBeenCalledTimes(1);
    const conflict = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idem)
      .send({ title: 'Outro' });
    expect(conflict.status).toBe(409);
    expect(writeEffects.createLead).toBe(1);
  });

  it('escrita sem X-Idempotency-Key → 400 declarado, sem efeito', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .send({ title: 'Lead API' });
    expect(res.status).toBe(400);
    expect(writeEffects.createLead).toBe(0);
  });

  it('escopo cruzado: leads:read não escreve; leads:write não escreve deals; write não lê', async () => {
    const { app, auditDenied } = buildApp();
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_A)
          .set(idem)
          .send({ title: 'x' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/deals/deal-a/items')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ name: 'Item', unitPrice: 10 })
      ).status,
    ).toBe(403);
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_LEADS_WRITE)).status).toBe(
      403,
    );
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'insufficient_scope', requiredScope: 'leads:write' }),
    );
    expect(writeEffects.createLead + writeEffects.addDealItem).toBe(0);
  });

  it('cross-tenant: PUT lead da org B, items/stage de deal da org B → 404 sem efeito', async () => {
    const { app } = buildApp();
    expect(
      (
        await request(app)
          .put('/api/v1/leads/lead-b')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ title: 'x' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/deals/deal-b/items')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set(idem)
          .send({ name: 'Item', unitPrice: 10 })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .put('/api/v1/deals/records/deal-b/stage')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set(idem)
          .send({ stageId: 'stage-1' })
      ).status,
    ).toBe(404);
    expect(writeEffects.updateLead + writeEffects.addDealItem + writeEffects.moveRecord).toBe(0);
  });

  it('PUT lead próprio, POST item e PUT stage na própria org → 2xx auditados', async () => {
    const { app } = buildApp();
    expect(
      (
        await request(app)
          .put('/api/v1/leads/lead-a')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set({ 'x-idempotency-key': 'idem-put' })
          .send({ title: 'Atualizado' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/deals/deal-a/items')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set({ 'x-idempotency-key': 'idem-item' })
          .send({ name: 'Item', unitPrice: 10 })
      ).status,
    ).toBe(201);
    expect(
      (
        await request(app)
          .put('/api/v1/deals/records/deal-a/stage')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set({ 'x-idempotency-key': 'idem-stage' })
          .send({ stageId: 'stage-1' })
      ).status,
    ).toBe(200);
    expect(writeEffects).toEqual({ createLead: 0, updateLead: 1, addDealItem: 1, moveRecord: 1 });
    expect(vi.mocked(AuditService.log)).toHaveBeenCalledTimes(3);
  });

  it('organizationId/owner forjados no corpo → 400; fechar negócio via chave → 403', async () => {
    const { app } = buildApp();
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ title: 'x', organizationId: 'org-b' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ title: 'x', owner: 'user-b' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .put('/api/v1/leads/lead-a')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ status: 'Negócios Ganhos' })
      ).status,
    ).toBe(403);
    expect(writeEffects.createLead + writeEffects.updateLead).toBe(0);
  });

  it('travas desligadas negam escrita (montar não ativa) e DELETE não é montado (405)', async () => {
    const killOff = buildApp({ isGloballyEnabled: () => false });
    expect(
      (
        await request(killOff.app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set(idem)
          .send({ title: 'x' })
      ).status,
    ).toBe(403);
    const orgOff = buildApp({ isEnabledForOrganization: async () => false });
    expect(
      (
        await request(orgOff.app)
          .post('/api/v1/deals/deal-a/items')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set(idem)
          .send({ name: 'Item', unitPrice: 10 })
      ).status,
    ).toBe(403);
    const { app } = buildApp();
    const notMounted = await request(app)
      .delete('/api/v1/leads/lead-a')
      .set('x-api-key', KEY_LEADS_WRITE);
    // Contrato atualizado: método sem escopo mapeado responde 405 + Allow (antes 404).
    expect(notMounted.status).toBe(405);
    expect(notMounted.headers.allow).toBe('GET, POST, PUT, OPTIONS');
    expect(notMounted.body).toMatchObject({ success: false, code: 'METHOD_NOT_ALLOWED', status: 405 });
    expect(writeEffects.createLead + writeEffects.addDealItem).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// R2 (parecer G4 Silas, ressalva 2): rate limit e auditoria POR CHAVE precisam
// de prova no CI antes de a escrita ser liberada em qualquer escopo. Estes
// testes são aditivos (nenhuma asserção anterior foi alterada) e usam só dados
// sintéticos e o relógio injetável. Não ativam nada: as travas reais seguem
// desligadas por padrão e é isso que o último bloco prova.
// ---------------------------------------------------------------------------
describe('R2 — rate limit por chave (leitura e escrita)', () => {
  const idemFor = (n: number) => ({ 'x-idempotency-key': `r2-idem-${n}` });

  it('escrita também consome o teto por chave: excedente → 429 + Retry-After, sem efeito e sem auditoria de escrita', async () => {
    const { app } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 2, maxPerOrganization: 1_000 },
    });
    for (const n of [1, 2]) {
      const ok = await request(app)
        .post('/api/v1/leads')
        .set('x-api-key', KEY_LEADS_WRITE)
        .set(idemFor(n))
        .send({ title: `Lead sintético ${n}` });
      expect(ok.status).toBe(201);
    }
    const blocked = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idemFor(3))
      .send({ title: 'Lead sintético 3' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body).toMatchObject({ success: false, code: 'RATE_LIMITED', status: 429 });
    expect(writeEffects.createLead).toBe(2);
    const writeAudits = vi
      .mocked(AuditService.log)
      .mock.calls.filter(([entry]) => entry.action === 'API_KEY_WRITE');
    expect(writeAudits).toHaveLength(2);
  });

  it('o teto é por chave: estourar uma chave não throttla outra chave (mesma org ou outra org)', async () => {
    const { app } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 1, maxPerOrganization: 1_000 },
    });
    const first = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idemFor(1))
      .send({ title: 'x' });
    expect(first.status).toBe(201);
    const second = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_LEADS_WRITE)
      .set(idemFor(2))
      .send({ title: 'y' });
    expect(second.status).toBe(429);
    // outra chave da MESMA org segue livre
    const sibling = await request(app)
      .post('/api/v1/deals/deal-a/items')
      .set('x-api-key', KEY_DEALS_WRITE)
      .set(idemFor(3))
      .send({ name: 'Item', unitPrice: 10 });
    expect(sibling.status).toBe(201);
    // chave de OUTRA org segue livre
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_B)).status).toBe(200);
  });

  it('janela fixa: após windowMs o contador da chave reinicia (relógio injetado)', async () => {
    let clock = 1_000_000;
    const { app } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 1, maxPerOrganization: 1_000 },
      now: () => clock,
    });
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
    const blocked = await request(app).get('/api/v1/leads').set('x-api-key', KEY_A);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('60');
    clock += 60_001;
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
  });

  it('negação por escopo vem ANTES do rate limit: não consome o teto da chave e é auditada por chave', async () => {
    const { app, auditDenied } = buildApp({
      rateLimit: { windowMs: 60_000, maxPerKey: 1, maxPerOrganization: 1_000 },
    });
    for (const n of [1, 2, 3]) {
      const denied = await request(app)
        .post('/api/v1/leads')
        .set('x-api-key', KEY_A) // só leads:read + contacts:read
        .set(idemFor(n))
        .send({ title: 'x' });
      expect(denied.status).toBe(403);
    }
    expect(auditDenied).toHaveBeenCalledTimes(3);
    for (const [entry] of auditDenied.mock.calls as unknown as Array<
      [
        {
          apiKeyId: string;
          organizationId: string;
          reason: string;
          requiredScope: string;
          route: string;
          status: number;
        },
      ]
    >) {
      expect(entry).toMatchObject({
        apiKeyId: 'key-a',
        organizationId: 'org-a',
        reason: 'insufficient_scope',
        requiredScope: 'leads:write',
        status: 403,
      });
      expect(entry.route).toContain('POST /api/v1/leads');
    }
    expect(writeEffects.createLead).toBe(0);
    // o teto de 1 da chave segue intacto: a primeira leitura permitida passa
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
  });
});

describe('R2 — auditoria por chave (negação e escrita)', () => {
  it('negação usa o auditor padrão do middleware: AuditLog por chave, ator apikey:<id>, org da chave, sem chave bruta', async () => {
    // Sem override de auditDenied: exercita auditDeniedDefault → AuditService.log.
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/leads',
      apiKeyAuthByMethod(
        { GET: 'leads:read', POST: 'leads:write' },
        {
          verify: fakeVerify,
          isGloballyEnabled: () => true,
          isEnabledForOrganization: async () => true,
          rateLimit: { windowMs: 60_000, maxPerKey: 300, maxPerOrganization: 1_000 },
        },
      ),
      apiKeyV1LeadRoutes,
    );
    app.use(errorHandler);

    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_A)
          .set({ 'x-idempotency-key': 'r2-default-1' })
          .send({ title: 'x' })
      ).status,
    ).toBe(403);
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_REVOKED)).status).toBe(
      401,
    );

    const calls = vi.mocked(AuditService.log).mock.calls.map(([entry]) => entry);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      action: 'API_KEY_ACCESS_DENIED',
      entity: 'APIKey',
      entityId: 'key-a',
      actorId: 'apikey:key-a',
      tenantId: 'org-a',
      afterState: expect.objectContaining({
        reason: 'insufficient_scope',
        requiredScope: 'leads:write',
        status: 403,
      }),
    });
    expect(calls[1]).toMatchObject({
      action: 'API_KEY_ACCESS_DENIED',
      entityId: 'key-revoked',
      actorId: 'apikey:key-revoked',
      afterState: expect.objectContaining({ reason: 'revoked', status: 401 }),
    });
    const serialized = JSON.stringify(calls);
    expect(serialized).not.toContain(KEY_A);
    expect(serialized).not.toContain(KEY_REVOKED);
  });

  it('escrita audita por chave (ator, org, escopo, rota, status, hash da idempotência) sem chave bruta nem payload', async () => {
    const { app } = buildApp();
    const secretPayload = 'PAYLOAD-SINTETICO-NAO-DEVE-VAZAR';
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_LEADS_WRITE)
          .set({ 'x-idempotency-key': 'r2-w-1' })
          .send({ title: secretPayload })
      ).status,
    ).toBe(201);
    expect(
      (
        await request(app)
          .post('/api/v1/deals/deal-a/items')
          .set('x-api-key', KEY_DEALS_WRITE)
          .set({ 'x-idempotency-key': 'r2-w-2' })
          .send({ name: secretPayload, unitPrice: 10 })
      ).status,
    ).toBe(201);

    const entries = vi.mocked(AuditService.log).mock.calls.map(([entry]) => entry);
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.actorId)).toEqual([
      'apikey:key-leads-write',
      'apikey:key-deals-write',
    ]);
    expect(entries.map((e) => e.action)).toEqual(['API_KEY_WRITE', 'API_KEY_WRITE']);
    expect(entries.every((e) => e.tenantId === 'org-a')).toBe(true);
    expect(entries.map((e) => (e.afterState as { scope: string }).scope)).toEqual([
      'leads:write',
      'deals:write',
    ]);
    for (const entry of entries) {
      const after = entry.afterState as {
        status: number;
        route: string;
        idempotencyKeyHash: string;
      };
      expect(after.status).toBeGreaterThanOrEqual(200);
      expect(after.status).toBeLessThan(300);
      expect(after.idempotencyKeyHash).toMatch(/^[0-9a-f]{64}$/);
    }
    const serialized = JSON.stringify(entries);
    for (const forbidden of [secretPayload, KEY_LEADS_WRITE, KEY_DEALS_WRITE, 'r2-w-1', 'r2-w-2']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('escrita que não vira 2xx não grava API_KEY_WRITE (400 sem idempotência, 403 de escopo)', async () => {
    const { app } = buildApp();
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_LEADS_WRITE)
          .send({ title: 'sem idempotência' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/leads')
          .set('x-api-key', KEY_DEALS)
          .set({ 'x-idempotency-key': 'r2-w-3' })
          .send({ title: 'sem escopo' })
      ).status,
    ).toBe(403);
    const writes = vi
      .mocked(AuditService.log)
      .mock.calls.filter(([entry]) => entry.action === 'API_KEY_WRITE');
    expect(writes).toHaveLength(0);
    expect(writeEffects.createLead).toBe(0);
  });
});

describe('R2 — escrita segue bloqueada por padrão em todos os escopos de escrita', () => {
  const idem = { 'x-idempotency-key': 'r2-lock-1' };
  const writeCalls = (app: express.Express) => [
    () =>
      request(app)
        .post('/api/v1/leads')
        .set('x-api-key', KEY_LEADS_WRITE)
        .set(idem)
        .send({ title: 'x' }),
    () =>
      request(app)
        .put('/api/v1/leads/lead-a')
        .set('x-api-key', KEY_LEADS_WRITE)
        .set(idem)
        .send({ title: 'x' }),
    () =>
      request(app)
        .post('/api/v1/deals/deal-a/items')
        .set('x-api-key', KEY_DEALS_WRITE)
        .set(idem)
        .send({ name: 'Item', unitPrice: 10 }),
    () =>
      request(app)
        .put('/api/v1/deals/records/deal-a/stage')
        .set('x-api-key', KEY_DEALS_WRITE)
        .set(idem)
        .send({ stageId: 'stage-1' }),
  ];

  it('catálogo: os únicos escopos de escrita são leads:write e deals:write (novo escopo de escrita exige revisar esta prova)', () => {
    expect(API_KEY_SCOPES.filter((scope) => scope.endsWith(':write'))).toEqual([
      'leads:write',
      'deals:write',
    ]);
  });

  it('padrões reais desligados: env sem "true" e flag de catálogo default false', () => {
    expect(isApiKeyAccessGloballyEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isApiKeyAccessGloballyEnabled({ API_KEY_ACCESS_ENABLED: 'false' } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(
      isApiKeyAccessGloballyEnabled({ API_KEY_ACCESS_ENABLED: 'TRUE' } as NodeJS.ProcessEnv),
    ).toBe(false);
    const flag = FEATURE_FLAG_REGISTRY.find((f) => f.key === 'API_KEY_ACCESS_ENABLED');
    expect(flag?.enabledByDefault).toBe(false);
  });

  it('kill switch REAL (env não definida): as 4 rotas de escrita negam 403 sem verificar chave, sem efeito e sem auditoria', async () => {
    vi.stubEnv('API_KEY_ACCESS_ENABLED', '');
    try {
      const verify = vi.fn(fakeVerify);
      // Sem override de isGloballyEnabled: vale o default real (lê process.env).
      const real = express();
      real.use(express.json());
      const deps = {
        verify,
        isEnabledForOrganization: async () => true,
        rateLimit: { windowMs: 60_000, maxPerKey: 300, maxPerOrganization: 1_000 },
      };
      real.use(
        '/api/v1/leads',
        apiKeyAuthByMethod({ GET: 'leads:read', POST: 'leads:write', PUT: 'leads:write' }, deps),
        apiKeyV1LeadRoutes,
      );
      real.use(
        '/api/v1/deals',
        apiKeyAuthByMethod({ GET: 'deals:read', POST: 'deals:write', PUT: 'deals:write' }, deps),
        apiKeyV1DealRoutes,
      );
      real.use(errorHandler);
      for (const call of writeCalls(real)) {
        expect((await call()).status).toBe(403);
      }
      expect(verify).not.toHaveBeenCalled();
      expect(writeEffects).toEqual({ createLead: 0, updateLead: 0, addDealItem: 0, moveRecord: 0 });
      expect(AuditService.log).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('flag da organização desligada: as 4 rotas de escrita negam 403 com auditoria por chave e sem efeito', async () => {
    const { app, auditDenied } = buildApp({ isEnabledForOrganization: async () => false });
    for (const call of writeCalls(app)) {
      expect((await call()).status).toBe(403);
    }
    expect(auditDenied).toHaveBeenCalledTimes(4);
    const seen = (
      auditDenied.mock.calls as unknown as Array<[{ apiKeyId: string; reason: string }]>
    ).map(([entry]) => [entry.apiKeyId, entry.reason]);
    expect(seen).toEqual([
      ['key-leads-write', 'organization_not_enabled'],
      ['key-leads-write', 'organization_not_enabled'],
      ['key-deals-write', 'organization_not_enabled'],
      ['key-deals-write', 'organization_not_enabled'],
    ]);
    expect(writeEffects).toEqual({ createLead: 0, updateLead: 0, addDealItem: 0, moveRecord: 0 });
    expect(
      vi.mocked(AuditService.log).mock.calls.filter(([e]) => e.action === 'API_KEY_WRITE'),
    ).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Terceira trava, so de ESCRITA (API_KEY_WRITE_ENABLED, default desligado;
// aprovada pelo Marcelo em 2026-12-15). Dados sinteticos. Nada e ligado fora
// do harness de teste.
// ---------------------------------------------------------------------------
describe('trava de escrita — terceira trava (API_KEY_WRITE_ENABLED)', () => {
  let idemSeq = 0;
  const nextIdem = () => {
    idemSeq += 1;
    return { 'x-idempotency-key': `write-lock-${idemSeq}` };
  };
  beforeEach(() => {
    idemSeq = 0;
  });
  const writeCalls = (app: express.Express) => [
    () =>
      request(app)
        .post('/api/v1/leads')
        .set('x-api-key', KEY_LEADS_WRITE)
        .set(nextIdem())
        .send({ title: 'x' }),
    () =>
      request(app)
        .put('/api/v1/leads/lead-a')
        .set('x-api-key', KEY_LEADS_WRITE)
        .set(nextIdem())
        .send({ title: 'x' }),
    () =>
      request(app)
        .post('/api/v1/deals/deal-a/items')
        .set('x-api-key', KEY_DEALS_WRITE)
        .set(nextIdem())
        .send({ name: 'Item', unitPrice: 10 }),
    () =>
      request(app)
        .put('/api/v1/deals/records/deal-a/stage')
        .set('x-api-key', KEY_DEALS_WRITE)
        .set(nextIdem())
        .send({ stageId: 'stage-1' }),
  ];
  const noEffects = { createLead: 0, updateLead: 0, addDealItem: 0, moveRecord: 0 };
  const writeAudits = () =>
    vi.mocked(AuditService.log).mock.calls.filter(([entry]) => entry.action === 'API_KEY_WRITE');

  it('default real desligado: só "true" exato liga a trava de escrita', () => {
    expect(isApiKeyWriteGloballyEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isApiKeyWriteGloballyEnabled({ API_KEY_WRITE_ENABLED: 'false' } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(
      isApiKeyWriteGloballyEnabled({ API_KEY_WRITE_ENABLED: 'TRUE' } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(isApiKeyWriteGloballyEnabled({ API_KEY_WRITE_ENABLED: '1' } as NodeJS.ProcessEnv)).toBe(
      false,
    );
    expect(
      isApiKeyWriteGloballyEnabled({ API_KEY_WRITE_ENABLED: 'true' } as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it('leitura ligada e escrita desligada (default real da env): as 4 rotas de escrita negam 403 no envelope de sempre, auditadas por chave, sem efeito', async () => {
    vi.stubEnv('API_KEY_WRITE_ENABLED', '');
    try {
      // Sem override de isWriteEnabled: vale o default real (lê process.env).
      const auditDenied = vi.fn(async () => undefined);
      const app = express();
      app.use(express.json());
      const deps = {
        verify: fakeVerify,
        isGloballyEnabled: () => true,
        isEnabledForOrganization: async () => true,
        auditDenied,
        rateLimit: { windowMs: 60_000, maxPerKey: 300, maxPerOrganization: 1_000 },
      };
      app.use(
        '/api/v1/leads',
        apiKeyAuthByMethod({ GET: 'leads:read', POST: 'leads:write', PUT: 'leads:write' }, deps),
        apiKeyV1LeadRoutes,
      );
      app.use(
        '/api/v1/deals',
        apiKeyAuthByMethod({ GET: 'deals:read', POST: 'deals:write', PUT: 'deals:write' }, deps),
        apiKeyV1DealRoutes,
      );
      app.use(errorHandler);
      for (const call of writeCalls(app)) {
        const res = await call();
        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({ success: false, code: 'FORBIDDEN', status: 403 });
      }
      expect(auditDenied).toHaveBeenCalledTimes(4);
      const seen = (
        auditDenied.mock.calls as unknown as Array<
          [{ apiKeyId: string; organizationId: string; reason: string; status: number }]
        >
      ).map(([entry]) => [entry.apiKeyId, entry.organizationId, entry.reason, entry.status]);
      expect(seen).toEqual([
        ['key-leads-write', 'org-a', 'write_not_enabled', 403],
        ['key-leads-write', 'org-a', 'write_not_enabled', 403],
        ['key-deals-write', 'org-a', 'write_not_enabled', 403],
        ['key-deals-write', 'org-a', 'write_not_enabled', 403],
      ]);
      expect(writeEffects).toEqual(noEffects);
      expect(writeAudits()).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('leitura segue funcionando com a trava de escrita desligada (4 rotas de leitura)', async () => {
    const { app, auditDenied } = buildApp({ isWriteEnabled: () => false });
    expect((await request(app).get('/api/v1/leads').set('x-api-key', KEY_A)).status).toBe(200);
    expect((await request(app).get('/api/v1/contacts').set('x-api-key', KEY_A)).status).toBe(200);
    expect((await request(app).get('/api/v1/deals').set('x-api-key', KEY_DEALS)).status).toBe(200);
    expect(
      (await request(app).get('/api/v1/reports/overview').set('x-api-key', KEY_DEALS)).status,
    ).toBe(200);
    expect(auditDenied).not.toHaveBeenCalled();
  });

  it('as 3 travas ligadas: as 4 rotas de escrita passam e gravam API_KEY_WRITE por chave', async () => {
    const { app } = buildApp({ isWriteEnabled: () => true });
    const statuses: number[] = [];
    for (const call of writeCalls(app)) statuses.push((await call()).status);
    expect(statuses).toEqual([201, 200, 201, 200]);
    expect(writeEffects).toEqual({ createLead: 1, updateLead: 1, addDealItem: 1, moveRecord: 1 });
    const audits = writeAudits().map(([entry]) => entry.actorId);
    expect(audits).toEqual([
      'apikey:key-leads-write',
      'apikey:key-leads-write',
      'apikey:key-deals-write',
      'apikey:key-deals-write',
    ]);
  });

  it('as 3 travas ligadas: a escrita continua sujeita ao rate limit por chave (429 + Retry-After, sem efeito)', async () => {
    const { app } = buildApp({
      isWriteEnabled: () => true,
      rateLimit: { windowMs: 60_000, maxPerKey: 1, maxPerOrganization: 1_000 },
    });
    const calls = writeCalls(app);
    expect((await calls[0]()).status).toBe(201);
    const blocked = await calls[1]();
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body).toMatchObject({ success: false, code: 'RATE_LIMITED', status: 429 });
    expect(writeEffects.updateLead).toBe(0);
    expect(writeAudits()).toHaveLength(1);
  });

  it('trava de escrita não substitui as outras: escopo insuficiente continua 403 insufficient_scope antes dela', async () => {
    const { app, auditDenied } = buildApp({ isWriteEnabled: () => false });
    const res = await request(app)
      .post('/api/v1/leads')
      .set('x-api-key', KEY_A)
      .set(nextIdem())
      .send({ title: 'x' });
    expect(res.status).toBe(403);
    expect(auditDenied).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'insufficient_scope', apiKeyId: 'key-a' }),
    );
  });
});

describe('Schemathesis ST204 — método sem escopo mapeado responde 405 + Allow', () => {
  it('PATCH /api/v1/leads e PATCH /api/v1/deals → 405, Allow com os métodos montados, sem verificar chave nem efeito', async () => {
    const verify = vi.fn(fakeVerify);
    const { app } = buildApp({ verify });
    for (const path of ['/api/v1/leads', '/api/v1/deals']) {
      const res = await request(app).patch(path).set('x-api-key', KEY_LEADS_WRITE);
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('GET, POST, PUT, OPTIONS');
      expect(res.body).toMatchObject({ success: false, code: 'METHOD_NOT_ALLOWED', status: 405 });
    }
    expect(verify).not.toHaveBeenCalled();
    expect(writeEffects).toEqual({ createLead: 0, updateLead: 0, addDealItem: 0, moveRecord: 0 });
  });
});

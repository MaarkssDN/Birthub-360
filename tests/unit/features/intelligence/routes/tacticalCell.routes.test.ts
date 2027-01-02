/**
 * Rotas dos 3 agentes táticos (account-detective, devils-advocate, promise-guardian) — antes o
 * catálogo prometia as URLs e elas respondiam 404. Cobre: sucesso com dado REAL do tenant, payload
 * inválido (400), RBAC (403), contexto de tenant ausente (500 honesto), acesso cruzado A/B (404) e
 * ausência de dado fabricado.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const publish = vi.fn().mockResolvedValue({});
vi.mock('../../../../../src/lib/queue/domainEventMesh.service.js', () => ({
  domainEventMesh: { publish: (...a: unknown[]) => publish(...a) },
}));
vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { tacticalCellRoutes } from '../../../../../src/features/intelligence/routes/tacticalCell.routes.js';
import { errorHandler } from '../../../../../src/shared/middlewares/errorHandler.js';

const DAY = 86_400_000;

// "Banco" com dois tenants: o where SEMPRE precisa trazer o organizationId do chamador.
const DATA = {
  company: { 'org-A': { id: 'co-1', tradeName: 'Acme', legalName: 'Acme SA', cnpj: '12345678000199', cnae: '6201-5', segment: 'Software', employeeCount: 120 } },
  lead: {
    'org-A': {
      id: 'lead-1',
      title: 'Contrato Acme',
      status: 'Reuniao_Agendada',
      probability: 85,
      expectedCloseAt: new Date('2026-12-30T00:00:00Z'),
      lastInteraction: new Date(Date.now() - 12 * DAY),
      company: { tradeName: 'Acme', legalName: 'Acme SA' },
    },
  },
} as const;

function makeDb(opts: { stageEnteredDaysAgo?: number | null; probability?: number | null } = {}) {
  const stageEntered = opts.stageEnteredDaysAgo === undefined ? 20 : opts.stageEnteredDaysAgo;
  const orgOf = (args: { where: { organizationId?: string } }) => args.where.organizationId as string;
  return {
    company: {
      findFirst: vi.fn(async (args: { where: { id: string; organizationId: string } }) =>
        args.where.id === 'co-1' ? ((DATA.company as Record<string, unknown>)[orgOf(args)] ?? null) : null,
      ),
    },
    note: { findMany: vi.fn(async () => [{ content: 'Cliente cita concorrente X' }]) },
    contact: { findMany: vi.fn(async () => [{ name: 'Maria', role: 'CFO' }]) },
    lead: {
      findFirst: vi.fn(async (args: { where: { id: string; organizationId: string } }) => {
        const lead = args.where.id === 'lead-1' ? (DATA.lead as Record<string, any>)[orgOf(args)] : null;
        if (!lead) return null;
        return opts.probability === undefined ? lead : { ...lead, probability: opts.probability };
      }),
    },
    leadStageHistory: {
      findFirst: vi.fn(async () =>
        stageEntered === null
          ? null
          : { stageName: 'Proposta', enteredAt: new Date(Date.now() - stageEntered * DAY) },
      ),
      findMany: vi.fn(async () => [
        { enteredAt: new Date('2026-10-01T00:00:00Z'), exitedAt: new Date('2026-10-05T00:00:00Z') },
        { enteredAt: new Date('2026-10-10T00:00:00Z'), exitedAt: new Date('2026-10-13T00:00:00Z') },
      ]),
    },
  };
}

function buildApp(opts: { org?: string; role?: string; db?: ReturnType<typeof makeDb> | null } = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const typed = req as unknown as { user: object; db?: unknown };
    typed.user = { id: 'u1', organizationId: opts.org ?? 'org-A', role: opts.role ?? 'GESTOR' };
    if (opts.db !== null) typed.db = opts.db ?? makeDb();
    next();
  });
  app.use('/api/agent', tacticalCellRoutes);
  app.use(errorHandler);
  return app;
}

beforeEach(() => publish.mockClear());

describe('POST /commercial-cell/account-detective/run', () => {
  const url = '/api/agent/commercial-cell/account-detective/run';

  it('gera o dossiê com o cadastro REAL do tenant, sem fonte nem nome fabricados', async () => {
    const db = makeDb();
    const res = await request(buildApp({ db })).post(url).send({ companyId: 'co-1' });

    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.companyName).toBe('Acme');
    expect(d.verifiedFacts.some((f: { value: string }) => f.value === 'Software')).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/Receita Federal do Brasil \(Consulta|Empresa Ref-|Nenhum sinal extraordinário/);
    expect(d.recentSignals).toEqual([]);
    expect(db.company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'co-1', organizationId: 'org-A' } }),
    );
  });

  it('acesso cruzado: conta da org A consultada pela org B → 404 (não vaza existência)', async () => {
    const res = await request(buildApp({ org: 'org-B' })).post(url).send({ companyId: 'co-1' });
    expect(res.status).toBe(404);
  });

  it('payload inválido → 400; papel sem permissão → 403; sem contexto de tenant → 500', async () => {
    expect((await request(buildApp()).post(url).send({})).status).toBe(400);
    expect((await request(buildApp()).post(url).send({ companyId: '   ' })).status).toBe(400);
    expect((await request(buildApp({ role: 'VISUALIZADOR' })).post(url).send({ companyId: 'co-1' })).status).toBe(403);
    expect((await request(buildApp({ db: null })).post(url).send({ companyId: 'co-1' })).status).toBe(500);
  });
});

describe('POST /commercial-cell/devils-advocate/run', () => {
  const url = '/api/agent/commercial-cell/devils-advocate/run';

  it('avalia o forecast com histórico real; sinais inexistentes viram dataGaps (nunca valor padrão)', async () => {
    const res = await request(buildApp()).post(url).send({ dealId: 'lead-1' });

    expect(res.status).toBe(200);
    const a = res.body.data;
    expect(a.dealTitle).toBe('Contrato Acme');
    expect(a.currentStage).toBe('Proposta');
    expect(a.stagnationMetrics.daysInCurrentStage).toBe(20);
    expect(a.stagnationMetrics.stageAverageDays).toBe(3.5);
    expect(a.stagnationMetrics.isStagnant).toBe(true);
    expect(a.dataGaps).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/objeções/),
        expect.stringMatching(/concorrentes/),
      ]),
    );
    expect(a.forecastRevisionRecommendation.currentProbability).toBe(85);
  });

  it('sem histórico de etapa: métricas ficam null e o gap é declarado', async () => {
    const res = await request(buildApp({ db: makeDb({ stageEnteredDaysAgo: null }) }))
      .post(url)
      .send({ dealId: 'lead-1' });

    expect(res.status).toBe(200);
    expect(res.body.data.stagnationMetrics.daysInCurrentStage).toBeNull();
    expect(res.body.data.stagnationMetrics.stageAverageDays).toBeNull();
    expect(res.body.data.dataGaps).toEqual(expect.arrayContaining(['dias na etapa atual']));
  });

  it('negócio sem probabilidade declarada → 422 (nada de 80% inventado)', async () => {
    const res = await request(buildApp({ db: makeDb({ probability: null }) }))
      .post(url)
      .send({ dealId: 'lead-1' });
    expect(res.status).toBe(422);
  });

  it('acesso cruzado → 404; payload inválido → 400; sem tenant → 500', async () => {
    expect((await request(buildApp({ org: 'org-B' })).post(url).send({ dealId: 'lead-1' })).status).toBe(404);
    expect((await request(buildApp()).post(url).send({})).status).toBe(400);
    expect((await request(buildApp({ db: null })).post(url).send({ dealId: 'lead-1' })).status).toBe(500);
  });
});

describe('POST /commercial-cell/promise-guardian/run', () => {
  const url = '/api/agent/commercial-cell/promise-guardian/run';
  const body = {
    interactionId: 'int-1',
    sourceType: 'meeting',
    content: 'Vou te enviar a proposta amanhã e te ligo na sexta.',
    sellerName: 'Carlos',
    leadId: 'lead-1',
  };

  it('extrai compromissos como pending_human_review e declara persisted:false', async () => {
    const res = await request(buildApp()).post(url).send(body);

    expect(res.status).toBe(200);
    expect(res.body.data.persisted).toBe(false);
    expect(res.body.data.status).toBe('pending_human_review');
    expect(res.body.data.commitments.length).toBeGreaterThan(0);
    for (const c of res.body.data.commitments) expect(c.approvalStatus).toBe('pending_human_review');
  });

  it('leadId de outro tenant → 404 e nada é extraído', async () => {
    const res = await request(buildApp({ org: 'org-B' })).post(url).send(body);
    expect(res.status).toBe(404);
    expect(publish).not.toHaveBeenCalled();
  });

  it('payload inválido → 400; papel sem permissão → 403; sem tenant → 500', async () => {
    expect((await request(buildApp()).post(url).send({ ...body, sourceType: 'sms' })).status).toBe(400);
    expect((await request(buildApp()).post(url).send({ ...body, content: '' })).status).toBe(400);
    expect((await request(buildApp({ role: 'VISUALIZADOR' })).post(url).send(body)).status).toBe(403);
    expect((await request(buildApp({ db: null })).post(url).send(body)).status).toBe(500);
  });
});

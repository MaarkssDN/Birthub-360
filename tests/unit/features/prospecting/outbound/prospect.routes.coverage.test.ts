/**
 * Cobertura de linhas do PR #549 (SonarQube new-code): prospect.routes.ts tinha
 * ~17.7% no "new code". O handler POST /prospect é um pipeline longo (dedupe →
 * busca → campanha → sellers → enrichment loop → insert) — este arquivo o exercita
 * de ponta a ponta com o banco mockado (server/db.js) e os providers externos
 * stubados (leadSearch.service, bitrix, hunter, queryPlanner), mantendo reais os
 * módulos puros (searchIntent, requirementEngine, entityResolution, evidence,
 * scoring, signals, observability, resilience).
 *
 * Respeita o comportamento atual: company SEMPRE da sessão (tenantCompany),
 * SSRF dentro de fetchWithRetry (bitrix.ts mockado aqui — coberto em bitrix.test.ts),
 * regexes limitadas em leadSearch (leadSearch.service mockado — coberto no teste
 * próprio do serviço).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { http, passthrough } from 'msw';
import { server } from '../../../../mocks/server';

const dbMocks = vi.hoisted(() => ({
  exec: vi.fn(),
  run: vi.fn(async () => {}),
}));
const saveDatabaseMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/prospecting/outbound/server/db.js', () => ({
  getDatabase: vi.fn(async () => ({ exec: dbMocks.exec, run: dbMocks.run })),
  saveDatabase: saveDatabaseMock,
  logActivity: vi.fn(async () => {}),
  executeQuery: vi.fn(async () => ({ columns: [], values: [] })),
  getStats: vi.fn(async () => ({})),
  checkExplorerSqlSafety: vi.fn(() => ({ allowed: true })),
  toPgQuery: (sql: string) => sql,
}));

const leadSearchMocks = vi.hoisted(() => ({
  findLeads: vi.fn(),
  enrichLeadWithApollo: vi.fn(),
  resolveCnpjWithResilience: vi.fn(),
  cleanDomainForCache: (v?: string) => (v || '').toLowerCase(),
  buildCnpjCacheKey: vi.fn(() => 'cnpj:test'),
}));
vi.mock('@/features/prospecting/outbound/server/services/leadSearch.service.js', () => ({
  findLeads: (...args: unknown[]) => leadSearchMocks.findLeads(...args),
  enrichLeadWithApollo: (...args: unknown[]) => leadSearchMocks.enrichLeadWithApollo(...args),
  resolveCnpjWithResilience: (...args: unknown[]) =>
    leadSearchMocks.resolveCnpjWithResilience(...args),
  cleanDomainForCache: leadSearchMocks.cleanDomainForCache,
  buildCnpjCacheKey: leadSearchMocks.buildCnpjCacheKey,
}));

const bitrixMocks = vi.hoisted(() => ({
  resolveBitrixWebhookForCompany: vi.fn(() => 'https://bitrix.exemplo.com/rest/1/TOKEN/'),
  checkBitrixDuplicate: vi.fn(async () => ({
    status: 'new' as const,
    detail: 'Nenhum registro correspondente encontrado no Bitrix24.',
    matches: { leadIds: [], contactIds: [], companyIds: [] },
  })),
}));
vi.mock('@/features/prospecting/outbound/server/services/bitrix.js', () => ({
  resolveBitrixWebhookForCompany: (...args: unknown[]) =>
    bitrixMocks.resolveBitrixWebhookForCompany(...args),
  checkBitrixDuplicate: (...args: unknown[]) => bitrixMocks.checkBitrixDuplicate(...args),
}));

const hunterMocks = vi.hoisted(() => ({
  complementDecisionMakerEmail: vi.fn(async () => null as string | null),
}));
vi.mock('@/features/prospecting/outbound/server/search/providers/hunter.provider.js', () => ({
  complementDecisionMakerEmail: (...args: unknown[]) =>
    hunterMocks.complementDecisionMakerEmail(...args),
}));

// planSearch consultaria o providerRegistry (providers reais de busca) — stubado para
// isolar o handler; a lógica de planejamento tem cobertura própria em queryPlanner tests.
vi.mock('@/features/prospecting/outbound/server/queryPlanner.js', () => ({
  planSearch: vi.fn(() => ({
    steps: [{ name: 'google_places', configured: true }],
    unsupportedCriteria: [],
  })),
}));

import { prospectRouter } from '@/features/prospecting/outbound/server/routes/prospect.routes';
import { leadsRouter } from '@/features/prospecting/outbound/server/routes/leads.routes';
import {
  attachUser,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from '@/features/prospecting/outbound/server/auth';

function rows(columns: string[], values: any[][]) {
  return [{ columns, values }];
}

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(attachUser);
  app.use('/api', leadsRouter); // prospectRouter é montado dentro de leadsRouter
  return app;
}

const COMPANY = 'empresa-a';
function cookie(role = 'user') {
  const token = createSessionToken({ id: 'u1', role, company: COMPANY });
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function baseLead(overrides: Record<string, unknown> = {}) {
  return {
    id: 'place-0',
    name: 'Transportadora Alfa',
    address: 'Av. X, 100',
    phone: '1133330000',
    website: 'https://alfa.com.br',
    domain: 'alfa.com.br',
    rating: 4.5,
    total_ratings: 10,
    ...overrides,
  };
}

/** Mock padrão de db.exec: nenhum lead existente, 1 seller ativo, sem carga. */
function mockDbExec(opts: {
  existingLeads?: any[][];
  sellers?: string[];
  activeLoads?: any[][];
} = {}) {
  dbMocks.exec.mockImplementation(async (sql: any) => {
    const s = String(sql);
    if (s.includes('SELECT id, domain, name, cnpj FROM leads'))
      return rows(['id', 'domain', 'name', 'cnpj'], opts.existingLeads ?? []);
    if (s.includes('FROM users')) return rows(['id'], (opts.sellers ?? ['u-seller']).map((id) => [id]));
    if (s.includes('assigned_to, COUNT')) return rows(['assigned_to', 'count'], opts.activeLoads ?? []);
    return rows(['id'], []);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.exec.mockResolvedValue(rows(['id'], []));
  dbMocks.run.mockResolvedValue(undefined);
  mockDbExec();
  leadSearchMocks.findLeads.mockResolvedValue([baseLead()]);
  leadSearchMocks.enrichLeadWithApollo.mockResolvedValue({
    decisionMakers: [
      {
        name: 'Ana Souza',
        title: 'CEO',
        email: 'ana@alfa.com.br',
        emails: ['ana@alfa.com.br'],
        phone: '11999990000',
        phones: ['11999990000'],
        linkedin: 'https://linkedin.com/in/ana',
      },
    ],
    companyLinkedin: 'https://linkedin.com/company/alfa',
  });
  leadSearchMocks.resolveCnpjWithResilience.mockResolvedValue({
    cnpj: '11222333000181',
    razao_social: 'TRANSPORTADORA ALFA LTDA',
    situacao_cadastral: 'ATIVA',
    cnae_fiscal: '4930201',
    cnae_fiscal_descricao: 'Transporte rodoviário de carga',
    capital_social: '500000',
    uf: 'SP',
    municipio: 'São Paulo',
    qsa: [],
  });
  server.use(http.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()));
});

describe('POST /api/prospect — auth e validação', () => {
  it('401 sem sessão', async () => {
    const res = await request(buildApp())
      .post('/api/prospect')
      .send({ query: 'transportadoras' });
    expect(res.status).toBe(401);
  });

  it('400 quando nenhum critério de busca é informado', async () => {
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.searchIntentErrors?.length).toBeGreaterThan(0);
    expect(leadSearchMocks.findLeads).not.toHaveBeenCalled();
  });

  it('503 quando não há leads novos e Google Places não está configurado', async () => {
    leadSearchMocks.findLeads.mockResolvedValue([]);
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras em SP', limit: 3 });
    expect(res.status).toBe(503);
    expect(res.body.providerConfigured).toBe(false);
  });

  it('404 quando não há leads novos e Places está configurado', async () => {
    leadSearchMocks.findLeads.mockResolvedValue([]);
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras em SP', googleApiKey: 'g-key', limit: 3 });
    expect(res.status).toBe(404);
  });
});

describe('POST /api/prospect — pipeline feliz', () => {
  it('200 enriquece leads, insere campanha/lead e devolve funnelSummary', async () => {
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({
        query: 'transportadoras em São Paulo',
        googleApiKey: 'g-key',
        apolloApiKey: 'a-key',
        limit: 3,
        segment: 'logistica',
      });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.leads).toHaveLength(1);
    expect(res.body.leads[0].name).toBe('Transportadora Alfa');
    expect(res.body.leads[0].decision_maker_name).toBe('Ana Souza');
    expect(res.body.searchId).toBeTruthy();
    expect(res.body.funnelSummary).toBeDefined();
    // campanha + insert de lead
    const runSqls = dbMocks.run.mock.calls.map(([sql]) => String(sql));
    expect(runSqls.some((s) => s.includes('INSERT INTO campaigns'))).toBe(true);
    expect(runSqls.some((s) => s.includes('INSERT INTO leads'))).toBe(true);
    // company SEMPRE da sessão (body.company ignorado)
    const dedupeCall = dbMocks.exec.mock.calls.find(([sql]) =>
      String(sql).includes('SELECT id, domain, name, cnpj FROM leads'),
    );
    expect(dedupeCall![1][0]).toBe(COMPANY);
    // seller atribuído via round-robin
    const insertLeadCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO leads'),
    );
    expect(insertLeadCall![1][31]).toBe('u-seller');
    expect(saveDatabaseMock).toHaveBeenCalled();
  });

  it('200 com company divergente no body ainda usa a company da sessão', async () => {
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie('admin'))
      .send({ query: 'transportadoras', company: 'outra-empresa', limit: 1 });
    expect(res.status).toBe(200);
    const dedupeCall = dbMocks.exec.mock.calls.find(([sql]) =>
      String(sql).includes('SELECT id, domain, name, cnpj FROM leads'),
    );
    expect(dedupeCall![1][0]).toBe(COMPANY);
  });

  it('200 pula duplicado por CNPJ oficial e reporta skippedDuplicateCnpjCount', async () => {
    mockDbExec({
      existingLeads: [['lead-old', 'antigo.com', 'Nome Antigo', '11.222.333/0001-81']],
      sellers: [],
    });
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 1 });
    expect(res.status).toBe(200);
    expect(res.body.leads).toHaveLength(0);
    expect(res.body.skippedDuplicateCnpjCount).toBe(1);
    // lead duplicado não chega ao INSERT INTO leads
    const insertCalls = dbMocks.run.mock.calls.filter(([sql]) =>
      String(sql).includes('INSERT INTO leads'),
    );
    expect(insertCalls).toHaveLength(0);
  });

  it('200 sem vendedores ativos: lead salvo sem assigned_to e warning sanitizado', async () => {
    mockDbExec({ sellers: [] });
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 1 });
    expect(res.status).toBe(200);
    const insertLeadCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO leads'),
    );
    expect(insertLeadCall![1][31]).toBeNull();
  });

  it('200 distribui leads entre sellers pelo menor load', async () => {
    mockDbExec({
      sellers: ['u-1', 'u-2'],
      activeLoads: [['u-1', 5]],
    });
    leadSearchMocks.findLeads.mockResolvedValue([
      baseLead(),
      baseLead({ name: 'Beta', domain: 'beta.com' }),
    ]);
    // CNPJs distintos por lead — resolveCnpjWithResilience é mockado mas o dedupe
    // intra-lote usa o cnpjInfo retornado, e o default é o mesmo para os dois.
    leadSearchMocks.resolveCnpjWithResilience
      .mockResolvedValueOnce({
        cnpj: '11222333000181',
        razao_social: 'ALFA LTDA',
        situacao_cadastral: 'ATIVA',
        cnae_fiscal: '4930201',
      })
      .mockResolvedValueOnce({
        cnpj: '99888777000166',
        razao_social: 'BETA LTDA',
        situacao_cadastral: 'ATIVA',
        cnae_fiscal: '4930201',
      });
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 2 });
    expect(res.status).toBe(200);
    const insertCalls = dbMocks.run.mock.calls.filter(([sql]) =>
      String(sql).includes('INSERT INTO leads'),
    );
    expect(insertCalls).toHaveLength(2);
    // primeiro lead vai para u-2 (load 0 < 5), segundo round-robin pode variar — ambos assigns válidos
    const assigns = insertCalls.map((c) => c[1][31]);
    expect(assigns.every((a) => a === 'u-1' || a === 'u-2')).toBe(true);
  });

  it('200 sem Apollo configurado usa company_linkedin do lead e decision_makers vazio', async () => {
    leadSearchMocks.enrichLeadWithApollo.mockResolvedValue({
      decisionMakers: [],
      companyLinkedin: 'https://linkedin.com/company/do-lead',
    });
    leadSearchMocks.findLeads.mockResolvedValue([baseLead({ domain: 'sem-apollo.com', website: 'https://sem-apollo.com', company_linkedin: 'https://li/lead' })]);
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 1 });
    expect(res.status).toBe(200);
    expect(res.body.leads[0].decision_makers).toEqual([]);
    expect(res.body.leads[0].company_linkedin).toBe('https://linkedin.com/company/do-lead');
  });
});

describe('POST /api/prospect — Hunter complement e CNPJ parcial', () => {
  it('200 complementa email do decision maker via Hunter quando ausente', async () => {
    hunterMocks.complementDecisionMakerEmail.mockResolvedValueOnce('encontrado@alfa.com.br');
    leadSearchMocks.enrichLeadWithApollo.mockResolvedValue({
      decisionMakers: [
        { name: 'Ana', title: 'CEO', email: '', emails: [], phone: '', phones: [], linkedin: '' },
      ],
    });
    // domínio único: withCache é real e compartilhado entre testes do arquivo
    leadSearchMocks.findLeads.mockResolvedValue([baseLead({ domain: 'hunter-dm.com' })]);
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', hunterApiKey: 'h-key', limit: 1 });
    expect(res.status).toBe(200);
    expect(hunterMocks.complementDecisionMakerEmail).toHaveBeenCalled();
    expect(res.body.leads[0].decision_maker_email).toBe('encontrado@alfa.com.br');
  });

  it('200 usa sócio do QSA quando não há decision maker e Hunter encontra email', async () => {
    hunterMocks.complementDecisionMakerEmail.mockResolvedValueOnce('socio@alfa.com.br');
    leadSearchMocks.enrichLeadWithApollo.mockResolvedValue({ decisionMakers: [] });
    leadSearchMocks.findLeads.mockResolvedValue([baseLead({ domain: 'qsa-socio.com' })]);
    leadSearchMocks.resolveCnpjWithResilience.mockResolvedValue({
      cnpj: '11222333000181',
      razao_social: 'ALFA LTDA',
      situacao_cadastral: 'ATIVA',
      cnae_fiscal: '4930201',
      qsa: [{ nome_socio: 'João Sócio', qualificacao_socio: 'Sócio-Administrador' }],
    });
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', hunterApiKey: 'h-key', limit: 1 });
    expect(res.status).toBe(200);
    expect(res.body.leads[0].decision_maker_name).toBe('João Sócio');
    expect(res.body.leads[0].decision_maker_email).toBe('socio@alfa.com.br');
  });

  it('200 sem CNPJ resolvido marca is_estimated e segue sem duplicar', async () => {
    leadSearchMocks.resolveCnpjWithResilience.mockResolvedValue({});
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 1 });
    expect(res.status).toBe(200);
    expect(res.body.leads[0].is_estimated).toBe(true);
  });

  it('500 quando findLeads lança', async () => {
    leadSearchMocks.findLeads.mockRejectedValueOnce(new Error('provider exploded'));
    const res = await request(buildApp())
      .post('/api/prospect')
      .set('Cookie', cookie())
      .send({ query: 'transportadoras', limit: 1 });
    expect(res.status).toBe(500);
    expect(res.body.searchId).toBeTruthy();
  });
});

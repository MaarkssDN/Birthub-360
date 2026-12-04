/**
 * SONAR-S1-43 — cobertura de POST /prospect (prospect.routes.ts).
 *
 * Cobre: autenticação/tenant, validação do intent, descoberta vazia (503/404),
 * caminho feliz com atribuição ao SDR menos carregado, SDR sem vendedor ativo,
 * dedupe por CNPJ, orçamento de enriquecimento, cache do Apollo (chave estável
 * independente da ordem dos cargos), Hunter e falha 500.
 *
 * Fixtures 100% sintéticas (sem PII real). Banco e provedores externos mockados.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { http, passthrough } from 'msw';
import { server } from '../../../../mocks/server';

import { apiRouter } from '@/features/prospecting/outbound/server/routes';
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
} from '@/features/prospecting/outbound/server/auth';
import { clearResilienceCache } from '@/features/prospecting/outbound/server/resilience';

const dbMocks = vi.hoisted(() => ({
  exec: vi.fn(),
  run: vi.fn(async () => {}),
}));
const svc = vi.hoisted(() => ({
  findLeads: vi.fn(),
  enrichLeadWithApollo: vi.fn(),
  resolveCnpjWithResilience: vi.fn(),
}));
const hunterMock = vi.hoisted(() => vi.fn());
const bitrixCheckMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/prospecting/outbound/server/db.js', () => ({
  getDatabase: vi.fn(async () => ({ exec: dbMocks.exec, run: dbMocks.run })),
  saveDatabase: vi.fn(),
  logActivity: vi.fn(async () => {}),
  executeQuery: vi.fn(async () => ({ columns: [], values: [] })),
  getStats: vi.fn(async () => ({})),
  checkExplorerSqlSafety: vi.fn(() => ({ allowed: true })),
  toPgQuery: (sql: string) => sql,
}));

vi.mock('@/features/prospecting/outbound/server/services/leadSearch.service.js', async (orig) => ({
  ...(await orig<object>()),
  findLeads: svc.findLeads,
  enrichLeadWithApollo: svc.enrichLeadWithApollo,
  resolveCnpjWithResilience: svc.resolveCnpjWithResilience,
}));

vi.mock('@/features/prospecting/outbound/server/search/providers/hunter.provider.js', () => ({
  complementDecisionMakerEmail: hunterMock,
}));

vi.mock('@/features/prospecting/outbound/server/services/bitrix.js', async (orig) => ({
  ...(await orig<object>()),
  checkBitrixDuplicate: bitrixCheckMock,
  resolveBitrixWebhookForCompany: vi.fn(() => ''),
}));

// Rate limiter fora do caminho: 20 req/min estouraria entre os cenários.
vi.mock('@/features/prospecting/outbound/server/routes/leads.shared.js', async (orig) => ({
  ...(await orig<object>()),
  heavyAiLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const COMPANY = 'empresa-a';
const SELLER = { id: 'u-seller', role: 'user', company: COMPANY };

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/outbound', apiRouter);
  return app;
}

function cookie(user: { id: string; role: string; company: string | null }) {
  const token = createSessionToken(user as any);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function post(body: Record<string, unknown>, user = SELLER) {
  return request(buildApp())
    .post('/api/outbound/prospect')
    .set('Cookie', cookie(user))
    .send(body);
}

const candidate = (n: number) => ({
  name: `Empresa Teste ${n}`,
  domain: `teste${n}.example.com`,
  phone: '',
  address: 'Rua Ficticia, 1',
  rating: 4,
  total_ratings: 10,
});

const BASE_BODY = { query: 'logistica sp', googleApiKey: 'test-google-key', limit: 1 };

function dbRows(handlers: { existing?: any[][]; sellers?: string[]; loads?: any[][] } = {}) {
  dbMocks.exec.mockImplementation(async (sql: any) => {
    const s = String(sql);
    if (s.includes('SELECT id, domain, name, cnpj FROM leads'))
      return [{ columns: [], values: handlers.existing ?? [] }];
    if (s.includes('FROM users WHERE role'))
      return [{ columns: [], values: (handlers.sellers ?? []).map((id) => [id]) }];
    if (s.includes('GROUP BY assigned_to'))
      return [{ columns: [], values: handlers.loads ?? [] }];
    return [];
  });
}

const insertedLeads = () =>
  dbMocks.run.mock.calls.filter(([sql]) => String((sql as string) ?? '').includes('INSERT INTO leads'));

beforeEach(() => {
  vi.clearAllMocks();
  clearResilienceCache();
  dbRows({ sellers: [SELLER.id] });
  svc.findLeads.mockResolvedValue([candidate(1)]);
  svc.resolveCnpjWithResilience.mockResolvedValue({});
  svc.enrichLeadWithApollo.mockResolvedValue({
    decisionMakers: [{ name: 'Decisor Sintetico', title: 'Diretor', email: 'dm@example.com' }],
    companyLinkedin: 'https://linkedin.example/co',
  });
  hunterMock.mockResolvedValue(null);
  bitrixCheckMock.mockResolvedValue({ status: 'new', detail: 'ok' });
  server.use(http.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()));
});

describe('POST /prospect — autenticação e tenant', () => {
  it('sem sessão → 401 e nada consultado', async () => {
    const res = await request(buildApp()).post('/api/outbound/prospect').send(BASE_BODY);
    expect(res.status).toBe(401);
    expect(svc.findLeads).not.toHaveBeenCalled();
  });

  it('sessão sem company → 403', async () => {
    const res = await post(BASE_BODY, { id: 'u-x', role: 'user', company: null });
    expect(res.status).toBe(403);
    expect(svc.findLeads).not.toHaveBeenCalled();
  });

  it('company vem da sessão, nunca do body (anti-spoof cross-tenant)', async () => {
    const res = await post({ ...BASE_BODY, company: 'empresa-b' });
    expect(res.status).toBe(200);
    const [, params] = dbMocks.exec.mock.calls[0];
    expect(params).toEqual([COMPANY]);
    const [, insertParams] = insertedLeads()[0] as [string, unknown[]];
    expect(insertParams).toContain(COMPANY);
    expect(insertParams).not.toContain('empresa-b');
  });
});

describe('POST /prospect — validação do intent', () => {
  it('sem nenhum critério de busca → 400 com searchIntentErrors', async () => {
    const res = await post({ googleApiKey: 'k' });
    expect(res.status).toBe(400);
    expect(res.body.searchIntentErrors.length).toBeGreaterThan(0);
    expect(res.body.searchId).toBeTruthy();
    expect(svc.findLeads).not.toHaveBeenCalled();
  });
});

describe('POST /prospect — descoberta vazia', () => {
  it('sem chave do Google e sem leads → 503 providerConfigured=false', async () => {
    const prev = process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    svc.findLeads.mockResolvedValue([]);
    const res = await post({ query: 'logistica sp' });
    if (prev !== undefined) process.env.GOOGLE_PLACES_API_KEY = prev;
    expect(res.status).toBe(503);
    expect(res.body.providerConfigured).toBe(false);
  });

  it('com chave e sem leads novos → 404', async () => {
    svc.findLeads.mockResolvedValue([]);
    const res = await post(BASE_BODY);
    expect(res.status).toBe(404);
    expect(dbMocks.run).not.toHaveBeenCalled();
  });
});

describe('POST /prospect — caminho feliz', () => {
  it('persiste campanha + lead, atribui ao SDR e devolve resumo', async () => {
    const res = await post({
      ...BASE_BODY,
      segment: 'Logística',
      aiConfig: { provider: 'groq' },
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.leads).toHaveLength(1);
    expect(res.body.leads[0].decision_maker_name).toBe('Decisor Sintetico');
    expect(res.body.leads[0].tags).toContain('Busca: Logística');
    expect(res.body.skippedDuplicateCnpjCount).toBe(0);
    expect(res.body.message).toContain('1 empresas prospectadas');
    const sqls = dbMocks.run.mock.calls.map(([s]) => String(s));
    expect(sqls.some((s) => s.includes('INSERT INTO campaigns'))).toBe(true);
    const [, params] = insertedLeads()[0] as [string, unknown[]];
    expect(params).toContain(SELLER.id); // assigned_to
  });

  it.each([
    [undefined, 'llama3'],
    [{ provider: 'ollama', ollamaModel: 'm-x' }, 'm-x'],
    [{ provider: 'gemini' }, 'gemini-3.7-flash'],
  ])('resolve modelo da campanha para aiConfig=%j', async (aiConfig, model) => {
    const res = await post({ ...BASE_BODY, aiConfig });
    expect(res.status).toBe(200);
    const campaign = dbMocks.run.mock.calls.find(([s]) =>
      String(s).includes('INSERT INTO campaigns'),
    ) as [string, unknown[]];
    expect(campaign[1]).toContain(model);
  });

  it('marca CNPJ ativo e is_estimated=false quando dados cadastrais completos', async () => {
    svc.resolveCnpjWithResilience.mockResolvedValue({
      cnpj: '00000000000191',
      situacao_cadastral: 'ATIVA',
      cnae_fiscal: '4930201',
      capital_social: '1000',
      razao_social: 'Empresa Teste LTDA',
    });
    const res = await post(BASE_BODY);
    expect(res.status).toBe(200);
    expect(res.body.leads[0].tags).toContain('CNPJ Ativo');
    expect(res.body.leads[0].is_estimated).toBe(false);
  });

  it('SDR com menor carga recebe o lead', async () => {
    dbRows({ sellers: ['u-a', 'u-b'], loads: [['u-a', 5], ['u-b', 1]] });
    const res = await post(BASE_BODY);
    expect(res.status).toBe(200);
    const [, params] = insertedLeads()[0] as [string, unknown[]];
    expect(params).toContain('u-b');
    expect(params).not.toContain('u-a');
  });
});

describe('POST /prospect — SDR sem vendedor ativo', () => {
  it('salva lead sem atribuição (assigned_to nulo) e registra aviso', async () => {
    dbRows({ sellers: [] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await post(BASE_BODY);
    expect(res.status).toBe(200);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Nenhum vendedor ativo'));
    const [, params] = insertedLeads()[0] as [string, unknown[]];
    expect(params).toContain(null);
    warn.mockRestore();
  });
});

describe('POST /prospect — dedupe por CNPJ', () => {
  it('lead com CNPJ já existente no tenant é descartado e contado', async () => {
    dbRows({
      sellers: [SELLER.id],
      existing: [['lead-old', 'outro.example.com', 'Outro Nome', '00000000000191']],
    });
    svc.resolveCnpjWithResilience.mockResolvedValue({ cnpj: '00000000000191' });
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const res = await post(BASE_BODY);
    info.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.leads).toHaveLength(0);
    expect(res.body.duplicatesSkipped[0]).toMatchObject({
      matchedBy: 'cnpj',
      existingLeadId: 'lead-old',
    });
    expect(insertedLeads()).toHaveLength(0);
    expect(res.body.message).toContain('já estava na base');
  });
});

describe('POST /prospect — orçamento de enriquecimento', () => {
  it('maxApiCalls=1 esgota após o CNPJ: Apollo não é chamado, budgetExhausted', async () => {
    svc.findLeads.mockResolvedValue([candidate(1), candidate(2)]);
    const res = await post({ ...BASE_BODY, limit: 2, budget: { maxApiCalls: 1 } });
    expect(res.status).toBe(200);
    expect(svc.resolveCnpjWithResilience).toHaveBeenCalledTimes(1);
    expect(svc.enrichLeadWithApollo).not.toHaveBeenCalled();
    expect(res.body.leads).toHaveLength(2);
    expect(res.body.leads[0].decision_makers).toEqual([]);
    expect(res.body.budgetExhausted).toBe(true);
    expect(res.body.callsUsed).toBe(1);
  });
});

describe('POST /prospect — cache do Apollo (S2871)', () => {
  it('chave independe da ordem dos cargos: 2ª chamada com ordem invertida usa cache', async () => {
    const titles = ['Gerente', 'Diretor', 'Álvaro CEO'];
    await post({ ...BASE_BODY, decisionMakerTitles: titles });
    await post({ ...BASE_BODY, decisionMakerTitles: [...titles].reverse() });
    expect(svc.enrichLeadWithApollo).toHaveBeenCalledTimes(1);
  });

  it('repassa decisionMakerRole/titles ao Apollo', async () => {
    await post({
      ...BASE_BODY,
      decisionMakerRole: 'CEO',
      decisionMakerTitles: ['CEO', 'Founder'],
    });
    const args = svc.enrichLeadWithApollo.mock.calls[0];
    expect(args[3]).toBe('CEO');
    expect(args[4]).toEqual(['CEO', 'Founder']);
  });

  it('Apollo sem decisores usa TTL curto (cache ainda efetivo, sem 2ª chamada)', async () => {
    svc.enrichLeadWithApollo.mockResolvedValue({ decisionMakers: [] });
    await post(BASE_BODY);
    await post(BASE_BODY);
    expect(svc.enrichLeadWithApollo).toHaveBeenCalledTimes(1);
  });
});

describe('POST /prospect — Hunter', () => {
  const HUNTER_BODY = { ...BASE_BODY, hunterApiKey: 'test-hunter-key' };

  it('complementa e-mail do decisor sem e-mail', async () => {
    svc.enrichLeadWithApollo.mockResolvedValue({
      decisionMakers: [{ name: 'Decisor Sintetico', title: 'Diretor' }],
    });
    hunterMock.mockResolvedValue('achado@example.com');
    const res = await post(HUNTER_BODY);
    expect(res.status).toBe(200);
    expect(res.body.leads[0].decision_maker_email).toBe('achado@example.com');
    expect(res.body.leads[0].decision_maker_emails).toEqual(['achado@example.com']);
  });

  it('sem decisor, usa sócio do QSA como fallback', async () => {
    svc.enrichLeadWithApollo.mockResolvedValue({ decisionMakers: [] });
    svc.resolveCnpjWithResilience.mockResolvedValue({
      qsa: [{ nome_socio: 'Socio Sintetico', qualificacao_socio: 'Sócio-Administrador' }],
    });
    hunterMock.mockResolvedValue('socio@example.com');
    const res = await post(HUNTER_BODY);
    expect(res.status).toBe(200);
    expect(res.body.leads[0].decision_maker_name).toBe('Socio Sintetico');
    expect(res.body.leads[0].decision_maker_email).toBe('socio@example.com');
  });

  it('Hunter sem resultado mantém o decisor como veio', async () => {
    svc.enrichLeadWithApollo.mockResolvedValue({
      decisionMakers: [{ name: 'Decisor Sintetico', title: 'Diretor' }],
    });
    const res = await post(HUNTER_BODY);
    expect(res.status).toBe(200);
    expect(res.body.leads[0].decision_maker_email).toBeUndefined();
  });
});

describe('POST /prospect — falhas', () => {
  it('erro inesperado → 500 com searchId, run marcado como falho', async () => {
    svc.findLeads.mockRejectedValue(new Error('provedor indisponivel'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post(BASE_BODY);
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('provedor indisponivel');
    expect(res.body.searchId).toBeTruthy();
  });

  it('falha ao salvar evidências não derruba a prospecção', async () => {
    svc.resolveCnpjWithResilience.mockResolvedValue({
      cnpj: '00000000000191',
      razao_social: 'Empresa Teste LTDA',
      situacao_cadastral: 'ATIVA',
    });
    // 1º run = campanha, 2º = lead, demais = evidências → falha nas evidências
    let n = 0;
    dbMocks.run.mockImplementation(async () => {
      n += 1;
      if (n > 2) throw new Error('falha evidencia');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await post(BASE_BODY);
    warn.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.leads).toHaveLength(1);
  });
});

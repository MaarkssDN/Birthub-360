import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSearchRun,
  resetSearchRunsForTests,
} from '@/features/prospecting/outbound/server/observability.js';
import { prospectRouter } from '@/features/prospecting/outbound/server/routes/prospect.routes.js';
import { clearResilienceCache } from '@/features/prospecting/outbound/server/resilience.js';

const fixtures = vi.hoisted(() => ({
  exec: vi.fn(async (_sql: string, _params?: unknown[]): Promise<unknown[]> => []),
  run: vi.fn(async (_sql: string, _params?: unknown[]) => {}),
  findLeads: vi.fn(),
  resolveCnpj: vi.fn(),
  enrichApollo: vi.fn(),
  checkBitrix: vi.fn(),
  hunterEmail: vi.fn(),
  saveFieldEvidence: vi.fn(),
  saveDatabase: vi.fn(),
}));

vi.mock('@/features/prospecting/outbound/server/db.js', () => ({
  getDatabase: vi.fn(async () => ({ exec: fixtures.exec, run: fixtures.run })),
  saveDatabase: fixtures.saveDatabase,
}));
vi.mock('@/features/prospecting/outbound/server/services/leadSearch.service.js', async (load) => ({
  ...(await load<
    typeof import('@/features/prospecting/outbound/server/services/leadSearch.service.js')
  >()),
  findLeads: fixtures.findLeads,
  resolveCnpjWithResilience: fixtures.resolveCnpj,
  enrichLeadWithApollo: fixtures.enrichApollo,
}));
vi.mock('@/features/prospecting/outbound/server/services/bitrix.js', () => ({
  resolveBitrixWebhookForCompany: () => '',
  checkBitrixDuplicate: fixtures.checkBitrix,
}));
vi.mock('@/features/prospecting/outbound/server/evidence.js', async (load) => ({
  ...(await load<typeof import('@/features/prospecting/outbound/server/evidence.js')>()),
  saveFieldEvidence: fixtures.saveFieldEvidence,
}));
vi.mock(
  '@/features/prospecting/outbound/server/search/providers/hunter.provider.js',
  async (load) => ({
    ...(await load<
      typeof import('@/features/prospecting/outbound/server/search/providers/hunter.provider.js')
    >()),
    complementDecisionMakerEmail: fixtures.hunterEmail,
  }),
);

const tenant = 'tenant-fixture';
const sampleLead = { name: 'Empresa Fictícia', domain: 'first.example.invalid' };
const otherLead = { name: 'Segunda Empresa Fictícia', domain: 'second.example.invalid' };

async function invokeProspect(body: Record<string, unknown>) {
  const route = prospectRouter.stack.find((layer) => layer.route?.path === '/prospect');
  const handler = route?.route?.stack.at(-1)?.handle;
  if (!handler) throw new Error('Handler da prospecção não encontrado.');
  const req = { body, outboundUser: { company: tenant } } as unknown as Request;
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  await handler(req, { json, status } as unknown as Response, vi.fn());
  return { json, status };
}

describe('legacy prospect orchestration with mocked adapters', () => {
  const blockedFetch = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    clearResilienceCache();
    resetSearchRunsForTests();
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
    vi.stubEnv('APOLLO_API_KEY', '');
    vi.stubEnv('HUNTER_API_KEY', '');
    blockedFetch.mockRejectedValue(new Error('Network is not available in this test.'));
    vi.stubGlobal('fetch', blockedFetch);
    fixtures.findLeads.mockResolvedValue([]);
    fixtures.resolveCnpj.mockResolvedValue({});
    fixtures.enrichApollo.mockResolvedValue({ decisionMakers: [] });
    fixtures.checkBitrix.mockResolvedValue({ status: 'unchecked', detail: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(blockedFetch).not.toHaveBeenCalled();
  });

  it.each([
    { input: {}, code: 503, fields: { providerConfigured: false } },
    { input: { googleApiKey: 'test-placeholder' }, code: 404, fields: {} },
  ])(
    'can distinguish missing discovery configuration from zero candidates ($code)',
    async ({ input, code, fields }) => {
      const { status, json } = await invokeProspect({ query: 'Pesquisa sintética', ...input });
      expect(status).toHaveBeenCalledExactlyOnceWith(code);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ searchId: expect.any(String), ...fields }),
      );
      expect(fixtures.run).not.toHaveBeenCalled();
      expect(fixtures.saveDatabase).not.toHaveBeenCalled();
    },
  );

  it('does not duplicate a candidate with an already-known confirmed identity in the same tenant', async () => {
    const cnpj = '99.999.999/9999-62'; // Synthetic checksum fixture.
    fixtures.exec.mockResolvedValueOnce([
      { values: [['existing-fixture', 'existing.example.invalid', 'Existing', cnpj]] },
    ]);
    fixtures.findLeads.mockResolvedValueOnce([sampleLead]);
    fixtures.resolveCnpj.mockResolvedValueOnce({ cnpj });
    const { status, json } = await invokeProspect({ query: 'Pesquisa sintética' });
    expect(status).not.toHaveBeenCalled();
    expect(fixtures.exec.mock.calls[0][1]).toEqual([tenant]);
    expect(fixtures.enrichApollo).not.toHaveBeenCalled();
    expect(fixtures.run.mock.calls.some(([sql]) => sql.includes('INSERT INTO leads'))).toBe(false);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        leads: [],
        skippedDuplicateCnpjCount: 1,
        duplicatesSkipped: [
          { name: sampleLead.name, matchedBy: 'cnpj', existingLeadId: 'existing-fixture' },
        ],
      }),
    );
  });

  it('stops enrichment when the API budget is consumed without dropping discovered companies', async () => {
    fixtures.findLeads.mockResolvedValueOnce([sampleLead, otherLead]);
    const { status, json } = await invokeProspect({
      query: 'Pesquisa sintética',
      budget: { maxApiCalls: 1 },
    });
    expect(status).not.toHaveBeenCalled();
    expect(fixtures.resolveCnpj).toHaveBeenCalledTimes(1);
    expect(fixtures.enrichApollo).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        callsUsed: 1,
        budgetExhausted: true,
        leads: [
          expect.objectContaining({ name: sampleLead.name, company: tenant }),
          expect.objectContaining({ name: otherLead.name, company: tenant }),
        ],
      }),
    );
  });

  it('counts a cold Apollo enrichment and forwards title filters without reordering them', async () => {
    fixtures.findLeads.mockResolvedValueOnce([sampleLead]);
    const requestedTitles = ['Operations', 'CEO'];
    const { status, json } = await invokeProspect({
      query: 'Pesquisa sintética',
      decisionMakerTitles: requestedTitles,
    });
    expect(status).not.toHaveBeenCalled();
    expect(fixtures.enrichApollo).toHaveBeenCalledWith(
      sampleLead.domain,
      sampleLead.name,
      '',
      undefined,
      requestedTitles,
      expect.any(Function),
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        leads: [expect.objectContaining({ name: sampleLead.name, company: tenant })],
        budget: expect.objectContaining({ used: { apiCalls: 3, paidCredits: 2, enrichments: 1 } }),
      }),
    );
  });

  it('records invalid intent without sending provider requests or persisting records', async () => {
    const { status, json } = await invokeProspect({ radiusKm: -1 });

    expect(status).toHaveBeenCalledExactlyOnceWith(400);
    const body = json.mock.calls[0][0];
    expect(body.searchIntentErrors).toHaveLength(2);
    expect(getSearchRun(body.searchId)).toMatchObject({ status: 'failed' });
    expect(fixtures.findLeads).not.toHaveBeenCalled();
    expect(fixtures.exec).not.toHaveBeenCalled();
    expect(fixtures.run).not.toHaveBeenCalled();
  });

  it('records a discovery failure and does not persist a campaign', async () => {
    fixtures.findLeads.mockRejectedValueOnce(new Error('Falha simulada de descoberta'));
    const { status, json } = await invokeProspect({ query: 'Pesquisa sintética' });

    expect(status).toHaveBeenCalledExactlyOnceWith(500);
    const body = json.mock.calls[0][0];
    expect(getSearchRun(body.searchId)).toMatchObject({
      status: 'failed',
      error: 'Falha simulada de descoberta',
    });
    expect(fixtures.run).not.toHaveBeenCalled();
    expect(fixtures.saveDatabase).not.toHaveBeenCalled();
  });

  it('assigns the least-loaded seller and preserves provider events and the lead if evidence cannot be saved', async () => {
    fixtures.exec
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ values: [['seller-busy'], ['seller-free']] }])
      .mockResolvedValueOnce([
        {
          values: [
            ['seller-busy', 3],
            ['seller-free', 1],
          ],
        },
      ]);
    fixtures.findLeads.mockImplementationOnce(async (options) => {
      options.onProviderCall({
        provider: 'google_places',
        operation: 'text_search',
        status: 'ok',
        latencyMs: 5,
      });
      options.onCandidateDiscarded({
        name: 'Empresa já prospectada',
        reasonCode: 'duplicate_pre_cnpj_domain_or_name',
        reason: 'Identidade encontrada no escopo da sessão.',
      });
      return [sampleLead];
    });
    fixtures.resolveCnpj.mockImplementationOnce(async (_lead, _key, onProviderCall) => {
      onProviderCall({ status: 'ok', latencyMs: 4, source: 'receita-fixture' });
      return { cnpj: '99.999.999/9999-62', razao_social: sampleLead.name, uf: 'MG' };
    });
    fixtures.enrichApollo.mockImplementationOnce(
      async (_domain, _name, _key, _role, _titles, log) => {
        log({ provider: 'apollo', operation: 'organization', status: 'ok', latencyMs: 3 });
        return {
          decisionMakers: [{ name: 'Decisor sintético', title: 'Gestor', email: '', linkedin: '' }],
        };
      },
    );
    fixtures.hunterEmail.mockResolvedValueOnce('contato@example.invalid');
    fixtures.saveFieldEvidence.mockRejectedValueOnce(new Error('Evidência indisponível'));

    const { status, json } = await invokeProspect({
      query: 'Pesquisa sintética',
      region: 'SP',
      hunterApiKey: 'test-placeholder',
    });

    expect(status).not.toHaveBeenCalled();
    const body = json.mock.calls[0][0];
    expect(body.leads).toEqual([
      expect.objectContaining({
        name: sampleLead.name,
        decision_maker_email: 'contato@example.invalid',
      }),
    ]);
    const savedLead = fixtures.run.mock.calls.find(([sql]) => sql.includes('INSERT INTO leads'));
    expect(savedLead?.[1]).toContain('seller-free');
    expect(savedLead?.[1]).not.toContain('seller-busy');
    expect(fixtures.saveFieldEvidence).toHaveBeenCalledOnce();
    expect(fixtures.saveDatabase).toHaveBeenCalledOnce();
    expect(getSearchRun(body.searchId)).toMatchObject({
      status: 'completed',
      providerCalls: [
        expect.objectContaining({ provider: 'google_places' }),
        expect.objectContaining({ provider: 'cnpj_receita_federal' }),
        expect.objectContaining({ provider: 'apollo' }),
      ],
      candidateDecisions: [
        expect.objectContaining({ decision: 'discarded' }),
        expect.objectContaining({ decision: 'included', unmatchedHardFilters: ['region'] }),
      ],
    });
  });

  it('uses an available registry partner when Apollo has no decision maker', async () => {
    fixtures.findLeads.mockResolvedValueOnce([sampleLead]);
    fixtures.resolveCnpj.mockResolvedValueOnce({ qsa: [{ nome_socio: 'Sócio sintético' }] });
    fixtures.hunterEmail.mockResolvedValueOnce('contato@example.invalid');

    const { json } = await invokeProspect({
      query: 'Pesquisa sintética',
      hunterApiKey: 'test-placeholder',
    });

    expect(fixtures.hunterEmail).toHaveBeenCalledWith(
      { name: 'Sócio sintético' },
      sampleLead.domain,
      'test-placeholder',
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        leads: [
          expect.objectContaining({
            decision_maker_name: 'Sócio sintético',
            decision_maker_email: 'contato@example.invalid',
          }),
        ],
      }),
    );
  });
});

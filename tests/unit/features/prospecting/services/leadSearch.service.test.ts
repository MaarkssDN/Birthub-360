import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildApolloTitlesCacheKeyPart,
  buildCnpjCacheKey,
  cleanDomain,
  cleanDomainForCache,
  slugify,
  normalizeLinkedInUrl,
  isCnpjLookupIncomplete,
  findLeads,
  enrichLeadWithApollo,
} from '../../../../../src/features/prospecting/outbound/server/services/leadSearch.service.js';

const placesMocks = vi.hoisted(() => ({ searchPlaces: vi.fn() }));
vi.mock(
  '../../../../../src/features/prospecting/outbound/server/search/providers/googlePlaces.provider.js',
  () => ({ searchPlaces: (...args: unknown[]) => placesMocks.searchPlaces(...args) }),
);

const apolloMocks = vi.hoisted(() => ({
  enrichOrganization: vi.fn(),
  searchAndMatchPeople: vi.fn(),
}));
vi.mock(
  '../../../../../src/features/prospecting/outbound/server/search/providers/apollo.provider.js',
  () => ({
    enrichOrganization: (...args: unknown[]) => apolloMocks.enrichOrganization(...args),
    searchAndMatchPeople: (...args: unknown[]) => apolloMocks.searchAndMatchPeople(...args),
  }),
);

vi.mock('../../../../../src/features/prospecting/outbound/server/cnpj.js', () => ({
  resolveAndEnrichCnpjForLead: vi.fn(async () => ({})),
}));

describe('leadSearch.service utils & cache keys', () => {
  describe('buildApolloTitlesCacheKeyPart', () => {
    it('preserves the empty legacy key for omitted and empty title lists', () => {
      expect(buildApolloTitlesCacheKeyPart()).toBe('');
      expect(buildApolloTitlesCacheKeyPart([])).toBe('');
    });

    it('uses a total, locale-independent order without changing the provider input', () => {
      const composed = 'Pr\u00e9sident';
      const decomposed = 'Pre\u0301sident';
      expect(composed).not.toBe(decomposed);
      expect(composed.localeCompare(decomposed, 'pt-BR')).toBe(0);

      const titles = Object.freeze([composed, 'Founder', decomposed, 'CEO']);
      const expected = `CEO,Founder,${decomposed},${composed}`;
      expect(buildApolloTitlesCacheKeyPart(titles)).toBe(expected);
      expect(buildApolloTitlesCacheKeyPart([...titles].reverse())).toBe(expected);
      expect(titles).toEqual([composed, 'Founder', decomposed, 'CEO']);
    });
  });

  describe('buildCnpjCacheKey', () => {
    it('returns cnpj key when valid 14+ digit CNPJ is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X', cnpj: '11.222.333/0001-81' })).toBe(
        'cnpj:11222333000181',
      );
    });

    it('returns domain key when CNPJ is missing but domain is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X', domain: 'EmpresaX.com.br' })).toBe(
        'cnpj:domain:empresax.com.br',
      );
    });

    it('returns name key when neither CNPJ nor domain is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X' })).toBe('cnpj:name:empresa x');
    });
  });

  describe('cleanDomain & cleanDomainForCache', () => {
    it('cleans domain removing protocol, www and paths', () => {
      expect(cleanDomain('https://www.example.com/page')).toBe('example.com');
      expect(cleanDomain('')).toBe('');
    });

    it('cleans domain for cache in lowercase', () => {
      expect(cleanDomainForCache('HTTPS://WWW.EXAMPLE.COM/PAGE')).toBe('example.com');
      expect(cleanDomainForCache(undefined)).toBe('');
    });
  });

  describe('slugify & normalizeLinkedInUrl', () => {
    it('converts text to slug format', () => {
      expect(slugify('Empresa de Tecnologia & Inovação')).toBe('empresa-de-tecnologia-inovacao');
    });

    it('normalizes linkedin URLs correctly', () => {
      expect(normalizeLinkedInUrl('linkedin.com/in/john')).toBe('https://www.linkedin.com/in/john');
      expect(normalizeLinkedInUrl('http://linkedin.com/in/john')).toBe('https://www.linkedin.com/in/john');
      expect(normalizeLinkedInUrl('')).toBe('');
    });
  });

  describe('isCnpjLookupIncomplete', () => {
    it('detects incomplete CNPJ lookup when cnpj_raw is present but razao_social is missing', () => {
      expect(isCnpjLookupIncomplete({ cnpj_raw: '11222333000181' })).toBe(true);
      expect(isCnpjLookupIncomplete({ cnpj_raw: '11222333000181', razao_social: 'Empresa LTDA' })).toBe(false);
    });
  });
});

function placeResult(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok',
    data: [
      {
        name: 'Transportes Alfa',
        address: 'Av. X, 1',
        phone: '1133330000',
        website: 'https://alfa-transporte.com.br/sobre',
        rating: 4.5,
        totalRatings: 30,
      },
    ],
    latencyMs: 10,
    httpStatus: 200,
    source: 'google',
    ...overrides,
  };
}

describe('findLeads', () => {
  beforeEach(() => vi.clearAllMocks());

  it('mapeia lugares para leads e limpa a query de filtros textuais', async () => {
    placesMocks.searchPlaces.mockResolvedValue(placeResult());
    const calls: any[] = [];
    const leads = await findLeads({
      query: 'transportadoras (SP) com 50 colaboradores em São Paulo',
      limit: 5,
      onProviderCall: (log) => calls.push(log),
    });
    expect(leads).toHaveLength(1);
    expect(leads[0].name).toBe('Transportes Alfa');
    expect(leads[0].domain).toBe('alfa-transporte.com.br');
    expect(leads[0].decision_makers).toEqual([]);
    // query enviada ao provider sem parênteses nem o trecho "com ... colaboradores"
    expect(placesMocks.searchPlaces.mock.calls[0][0]).toBe('transportadoras em São Paulo');
    expect(calls[0]).toMatchObject({ provider: 'google_places', status: 'ok' });
  });

  it('gera domínio slug quando o lugar não tem website', async () => {
    placesMocks.searchPlaces.mockResolvedValue(
      placeResult({ data: [{ name: 'Logística Beta', address: '', phone: '', website: '' }] }),
    );
    const leads = await findLeads({ query: 'logística', limit: 5 });
    expect(leads[0].domain).toBe('logistica-beta.com.br');
  });

  it('descarta duplicados por domínio/nome normalizado e notifica callback', async () => {
    placesMocks.searchPlaces.mockResolvedValue(placeResult());
    const discarded: any[] = [];
    const leads = await findLeads({
      query: 'transportadoras',
      limit: 5,
      excludeDomains: new Set(['alfa-transporte.com.br']),
      onCandidateDiscarded: (log) => discarded.push(log),
    });
    expect(leads).toHaveLength(0);
    expect(discarded[0].reasonCode).toBe('duplicate_pre_cnpj_domain_or_name');
  });

  it('devolve [] quando o provider falha (error/timeout/rate_limited)', async () => {
    for (const status of ['error', 'timeout', 'rate_limited']) {
      placesMocks.searchPlaces.mockResolvedValue(
        placeResult({ status, data: undefined, errorMessage: 'falhou' }),
      );
      const leads = await findLeads({ query: 'x', limit: 5 });
      expect(leads).toEqual([]);
    }
  });

  it('respeita o limit após o filtro de duplicados', async () => {
    placesMocks.searchPlaces.mockResolvedValue(
      placeResult({
        data: [
          { name: 'A Um', website: 'https://a1.com' },
          { name: 'A Dois', website: 'https://a2.com' },
          { name: 'A Três', website: 'https://a3.com' },
        ],
      }),
    );
    const leads = await findLeads({ query: 'x', limit: 2 });
    expect(leads).toHaveLength(2);
  });
});

describe('enrichLeadWithApollo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('retorna decision makers mapeados e linkedin da empresa quando tudo ok', async () => {
    apolloMocks.enrichOrganization.mockResolvedValue({
      status: 'ok',
      data: { linkedinUrl: 'linkedin.com/company/alfa' },
    });
    apolloMocks.searchAndMatchPeople.mockResolvedValue({
      status: 'ok',
      data: [
        {
          name: 'Ana Souza',
          title: 'CEO',
          email: 'ana@alfa.com',
          phone: '11999990000',
          linkedinUrl: 'linkedin.com/in/ana',
        },
        { name: 'Sem Contato', title: 'Analista' },
      ],
    });
    const calls: any[] = [];
    const res = await enrichLeadWithApollo(
      'https://www.alfa-enrich.com.br/x',
      'Alfa Enrich',
      'apollo-key',
      'CEO',
      ['CEO', 'Founder'],
      (log) => calls.push(log),
    );
    // domínio limpo antes de chamar os providers
    expect(apolloMocks.enrichOrganization.mock.calls[0][0]).toBe('alfa-enrich.com.br');
    expect(res.companyLinkedin).toBe('https://www.linkedin.com/company/alfa');
    expect(res.decisionMakers).toHaveLength(2);
    expect(res.decisionMakers[0].emails).toEqual(['ana@alfa.com']);
    expect(res.decisionMakers[0].linkedin).toBe('https://www.linkedin.com/in/ana');
    expect(res.decisionMakers[1].emails).toEqual([]);
    expect(calls.map((c) => c.operation)).toEqual(['organization_enrich', 'people_search']);
  });

  it('devolve lista vazia quando people_search falha, mantendo companyLinkedin', async () => {
    apolloMocks.enrichOrganization.mockResolvedValue({
      status: 'ok',
      data: { linkedinUrl: 'https://linkedin.com/company/x' },
    });
    apolloMocks.searchAndMatchPeople.mockResolvedValue({
      status: 'rate_limited',
      errorMessage: 'quota',
    });
    const res = await enrichLeadWithApollo('alfa2-enrich.com', 'Alfa2');
    expect(res.decisionMakers).toEqual([]);
    expect(res.companyLinkedin).toBe('https://www.linkedin.com/company/x');
  });

  it('usa APOLLO_PREFERRED_TITLES quando preferredTitles não é informado', async () => {
    apolloMocks.enrichOrganization.mockResolvedValue({ status: 'error', errorMessage: 'down' });
    apolloMocks.searchAndMatchPeople.mockResolvedValue({ status: 'ok', data: [] });
    await enrichLeadWithApollo('alfa3-enrich.com', 'Alfa3');
    const titlesArg = apolloMocks.searchAndMatchPeople.mock.calls[0][2];
    expect(titlesArg).toContain('CEO');
    expect(titlesArg.length).toBeGreaterThan(5);
  });
});

/**
 * Cobertura do PR #549: marketIntelligenceCompany.service.ts (180/215 linhas
 * descobertas). Exercita parse/normalização da query do catálogo, listagem via
 * Prisma com fallback para a base de amostra, detalhe com fallback BrasilAPI →
 * MinhaReceita e approveToPipeline (criação/reuso de Company+Lead e race P2002).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MarketIntelligenceIcpTier } from '@prisma/client';

const prismaMocks = vi.hoisted(() => ({
  marketIntelligenceDatasetFindFirst: vi.fn(),
  marketIntelligenceCompanyFindMany: vi.fn(),
  marketIntelligenceCompanyCount: vi.fn(),
  marketIntelligenceCompanyFindFirst: vi.fn(),
  companyFindFirst: vi.fn(),
  companyCreate: vi.fn(),
  leadCreate: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    marketIntelligenceDataset: {
      findFirst: (...args: unknown[]) => prismaMocks.marketIntelligenceDatasetFindFirst(...args),
    },
    marketIntelligenceCompany: {
      findMany: (...args: unknown[]) => prismaMocks.marketIntelligenceCompanyFindMany(...args),
      count: (...args: unknown[]) => prismaMocks.marketIntelligenceCompanyCount(...args),
      findFirst: (...args: unknown[]) => prismaMocks.marketIntelligenceCompanyFindFirst(...args),
    },
    company: {
      findFirst: (...args: unknown[]) => prismaMocks.companyFindFirst(...args),
      create: (...args: unknown[]) => prismaMocks.companyCreate(...args),
    },
    lead: {
      create: (...args: unknown[]) => prismaMocks.leadCreate(...args),
    },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  approveToPipeline,
  CNPJ_CATALOG_PATTERN,
  CompanyCatalogValidationError,
  getMarketIntelligenceCompany,
  listMarketIntelligenceCompanies,
  normalizeCatalogCnpj,
  normalizeCatalogSearch,
  parseCompanyCatalogQuery,
  SAMPLE_COMPANIES,
} from '@/features/market-intelligence/server/marketIntelligenceCompany.service';

const DATASET_ROW = {
  id: 'ds-1',
  competencia: '2026-10',
  source: 'RECEITA_FEDERAL',
  sourceVersion: 'v1',
  sourceUrl: 'https://dados.gov.br/x',
  recordsImported: 100n,
  recordsActive: 90n,
  hash: 'abc123',
  pipelineVersion: 'p1',
  activatedAt: new Date('2026-10-01T00:00:00Z'),
};

const originalFetch = global.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  prismaMocks.marketIntelligenceDatasetFindFirst.mockResolvedValue(DATASET_ROW);
  prismaMocks.marketIntelligenceCompanyFindMany.mockResolvedValue([]);
  prismaMocks.marketIntelligenceCompanyCount.mockResolvedValue(0);
  prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue(null);
  prismaMocks.companyFindFirst.mockResolvedValue(null);
  prismaMocks.leadCreate.mockResolvedValue({ id: 'lead-1' });
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('normalização e parsing da query do catálogo', () => {
  it('normalizeCatalogSearch remove acentos e símbolos', () => {
    expect(normalizeCatalogSearch('  Jamef Transportes & Cia.  ')).toBe('JAMEF TRANSPORTES CIA');
    expect(normalizeCatalogSearch('Ação çãõ')).toBe('ACAO CAO');
  });

  it('normalizeCatalogCnpj mantém só alfanuméricos em maiúsculas', () => {
    expect(normalizeCatalogCnpj('20.147.617/0001-41')).toBe('20147617000141');
  });

  it('CNPJ_CATALOG_PATTERN exige 12 alfanuméricos + 2 dígitos', () => {
    expect(CNPJ_CATALOG_PATTERN.test('20147617000141')).toBe(true);
    expect(CNPJ_CATALOG_PATTERN.test('2014761700014A')).toBe(false);
    expect(CNPJ_CATALOG_PATTERN.test('123')).toBe(false);
  });

  it('parse defaults: situacao ATIVA, sort name, page 1, pageSize 25', () => {
    const q = parseCompanyCatalogQuery({});
    expect(q).toMatchObject({ situacao: 'ATIVA', sort: 'name', page: 1, pageSize: 25 });
    expect(q.q).toBeUndefined();
    expect(q.cnpj).toBeUndefined();
  });

  it('parse completo: todos os filtros', () => {
    const q = parseCompanyCatalogQuery({
      q: 'jamef',
      cnpj: '20.147.617/0001-41',
      uf: 'mg',
      municipio: 'Belo Horizonte',
      municipioIbge: '3106200',
      cnae: '4930',
      situacao: 'TODAS',
      porte: 'demais',
      icpTier: 'muito_alto',
      matrizFilial: 'matriz',
      page: '2',
      pageSize: '50',
      sort: 'capital',
    });
    expect(q).toMatchObject({
      q: 'jamef',
      cnpj: '20147617000141',
      uf: 'MG',
      municipio: 'Belo Horizonte',
      municipioIbge: '3106200',
      cnae: '4930',
      situacao: null,
      porte: 'DEMAIS',
      icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
      matrizFilial: 'MATRIZ',
      page: 2,
      pageSize: 50,
      sort: 'capital',
    });
  });

  it('parse cnpjRoot com 8 dígitos vira cnpjRoot (não cnpj)', () => {
    const q = parseCompanyCatalogQuery({ cnpj: '20147617' });
    expect(q.cnpj).toBeUndefined();
    expect(q.cnpjRoot).toBe('20147617');
  });

  it('rejeita CNPJ inválido, UF inválida, IBGE inválido, ICP inválido, matrizFilial inválido', () => {
    expect(() => parseCompanyCatalogQuery({ cnpj: '1234567890123' })).toThrow(
      CompanyCatalogValidationError,
    );
    // CNPJ com DV não-numérico também falha o pattern
    expect(() => parseCompanyCatalogQuery({ cnpj: 'ABCDEFGHIJKLZZ' })).toThrow(
      CompanyCatalogValidationError,
    );
    expect(() => parseCompanyCatalogQuery({ uf: 'MGX' })).toThrow(CompanyCatalogValidationError);
    expect(() => parseCompanyCatalogQuery({ municipioIbge: '123' })).toThrow(
      CompanyCatalogValidationError,
    );
    expect(() => parseCompanyCatalogQuery({ icpTier: 'GOLD' })).toThrow(
      CompanyCatalogValidationError,
    );
    expect(() => parseCompanyCatalogQuery({ matrizFilial: 'FILIALX' })).toThrow(
      CompanyCatalogValidationError,
    );
  });

  it('pageSize é limitado a 100 e aceita limit como alias', () => {
    expect(parseCompanyCatalogQuery({ pageSize: '500' }).pageSize).toBe(100);
    expect(parseCompanyCatalogQuery({ limit: '10' }).pageSize).toBe(10);
    expect(parseCompanyCatalogQuery({ page: '0', pageSize: '-5' })).toMatchObject({
      page: 1,
      pageSize: 25,
    });
  });
});

describe('listMarketIntelligenceCompanies', () => {
  const baseQuery = parseCompanyCatalogQuery({});

  it('lista via Prisma e serializa capitalSocial como string', async () => {
    prismaMocks.marketIntelligenceCompanyFindMany.mockResolvedValue([
      { id: 'mic-1', cnpj: '20147617000141', razaoSocial: 'JAMEF', capitalSocial: 15000000 },
    ]);
    prismaMocks.marketIntelligenceCompanyCount.mockResolvedValue(1);
    const res = await listMarketIntelligenceCompanies(baseQuery);
    expect(res.data).toHaveLength(1);
    expect(res.data[0].capitalSocial).toBe('15000000');
    expect(res.meta).toMatchObject({ page: 1, pageSize: 25, total: 1, totalPages: 1 });
    expect(res.dataset.competencia).toBe('2026-10');
    expect(res.dataset.recordsImported).toBe(100);
    const where = prismaMocks.marketIntelligenceCompanyFindMany.mock.calls[0][0].where;
    expect(where.datasetId).toBe('ds-1');
    expect(where.situacaoCadastral).toBe('ATIVA');
  });

  it('monta where com todos os filtros e ordenação por capital', async () => {
    const q = parseCompanyCatalogQuery({
      q: 'jamef',
      cnpj: '20147617000141',
      uf: 'MG',
      municipio: 'Belo',
      municipioIbge: '3106200',
      cnae: '4930',
      situacao: 'ATIVA',
      porte: 'DEMAIS',
      icpTier: 'MUITO_ALTO',
      matrizFilial: 'MATRIZ',
      sort: 'capital',
      page: '2',
      pageSize: '10',
    });
    prismaMocks.marketIntelligenceCompanyCount.mockResolvedValue(0); // força fallback também
    await listMarketIntelligenceCompanies(q);
    const args = prismaMocks.marketIntelligenceCompanyFindMany.mock.calls[0][0];
    expect(args.where.cnpj).toBe('20147617000141');
    expect(args.where.uf).toBe('MG');
    expect(args.where.municipioIbge).toBe('3106200');
    expect(args.where.municipioNome).toEqual({ contains: 'Belo', mode: 'insensitive' });
    expect(args.where.cnaePrincipal).toEqual({ startsWith: '4930' });
    expect(args.where.porte).toBe('DEMAIS');
    expect(args.where.icpTier).toBe(MarketIntelligenceIcpTier.MUITO_ALTO);
    expect(args.where.matrizFilial).toBe('MATRIZ');
    expect(args.where.OR).toBeDefined();
    expect(args.orderBy[0]).toEqual({ capitalSocial: 'desc' });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
  });

  it('cai para a base de amostra quando o banco retorna total 0', async () => {
    const res = await listMarketIntelligenceCompanies(
      parseCompanyCatalogQuery({ uf: 'MG' }),
    );
    expect(res.data.length).toBeGreaterThan(0);
    expect(res.data.every((c: any) => c.uf === 'MG')).toBe(true);
    expect(res.meta.total).toBe(res.data.length);
  });

  it('fallback por exceção do Prisma também usa amostra', async () => {
    prismaMocks.marketIntelligenceCompanyFindMany.mockRejectedValue(new Error('db off'));
    prismaMocks.marketIntelligenceCompanyCount.mockRejectedValue(new Error('db off'));
    const res = await listMarketIntelligenceCompanies(baseQuery);
    expect(res.data.length).toBe(SAMPLE_COMPANIES.length);
  });

  it('fallback filtra amostra por q, cnae, icpTier, matrizFilial e ordena por icp', async () => {
    const res = await listMarketIntelligenceCompanies(
      parseCompanyCatalogQuery({
        q: 'jamef',
        cnae: '4930',
        icpTier: 'MUITO_ALTO',
        matrizFilial: 'MATRIZ',
        sort: 'icp',
      }),
    );
    expect(res.data).toHaveLength(1);
    expect(res.data[0].razaoSocial).toContain('JAMEF');
  });

  it('usa SAMPLE_DATASET quando a tabela de datasets está indisponível', async () => {
    prismaMocks.marketIntelligenceDatasetFindFirst.mockRejectedValue(new Error('no table'));
    const res = await listMarketIntelligenceCompanies(baseQuery);
    expect(res.dataset.source).toContain('Receita Federal');
    expect(res.data.length).toBeGreaterThan(0);
  });
});

describe('getMarketIntelligenceCompany', () => {
  it('rejeita CNPJ inválido', async () => {
    await expect(getMarketIntelligenceCompany('123')).rejects.toThrow(
      CompanyCatalogValidationError,
    );
  });

  it('retorna empresa do banco com provenance', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue({
      id: 'mic-1',
      cnpj: '20147617000141',
      razaoSocial: 'JAMEF',
      capitalSocial: 100,
      icpTier: MarketIntelligenceIcpTier.ALTO,
      hasRntrc: true,
    });
    const res = await getMarketIntelligenceCompany('20.147.617/0001-41');
    expect(res.company.razaoSocial).toBe('JAMEF');
    expect(res.company.capitalSocial).toBe('100');
    expect(res.company.provenance.icp).toBe('DERIVED');
    expect(res.company.provenance.rntrcCompany).toBe('OBSERVED_ANTT_RNTRC');
  });

  it('cai para a amostra quando não está no banco', async () => {
    const res = await getMarketIntelligenceCompany('20147617000141');
    expect(res.company.razaoSocial).toBe('JAMEF TRANSPORTES LTDA');
    expect(res.company.provenance.publicContact).toBe('REDACTED_GLOBAL_CATALOG');
  });

  it('consulta BrasilAPI em tempo real quando não está em banco nem amostra', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          razao_social: 'TRANSPORTADORA XYZ LTDA',
          nome_fantasia: 'XYZ',
          identificador_matriz_filial: 1,
          situacao_cadastral: '02',
          descricao_situacao_cadastral: 'ATIVA',
          cnae_fiscal: '4930202',
          cnae_fiscal_descricao: 'Transporte rodoviário',
          porte: 'DEMAIS',
          capital_social: 1000000,
          codigo_municipio_ibge: 3550308,
          municipio: 'São Paulo',
          uf: 'SP',
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const res = await getMarketIntelligenceCompany('99999999000199');
    expect(res.company.razaoSocial).toBe('TRANSPORTADORA XYZ LTDA');
    expect(res.company.icpTier).toBe(MarketIntelligenceIcpTier.MUITO_ALTO);
    expect(res.company.matrizFilial).toBe('MATRIZ');
    expect(res.company.dataOrigin).toBe('OBSERVED');
  });

  it('usa MinhaReceita como fallback quando BrasilAPI falha', async () => {
    global.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('brasilapi down'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            razao_social: 'MINHA RECEITA SA',
            cnae_fiscal: '6201501', // fora do setor de transporte → ALTO
            matriz_filial: 'MATRIZ',
            municipio: 'Curitiba',
            uf: 'PR',
          }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch;
    const res = await getMarketIntelligenceCompany('88888888000188');
    expect(res.company.razaoSocial).toBe('MINHA RECEITA SA');
    expect(res.company.icpTier).toBe(MarketIntelligenceIcpTier.ALTO);
    expect(res.company.uf).toBe('PR');
  });

  it('devolve company null quando todas as fontes falham', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response('err', { status: 500 })) as unknown as typeof fetch;
    const res = await getMarketIntelligenceCompany('77777777000177');
    expect(res.company).toBeNull();
    expect(res.dataset).toBeDefined();
  });
});

describe('approveToPipeline', () => {
  it('404 quando a empresa não existe no catálogo', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue(null);
    global.fetch = vi.fn().mockResolvedValue(new Response('err', { status: 500 })) as unknown as typeof fetch;
    await expect(approveToPipeline('org-1', '77777777000177')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('reutiliza Company existente com Lead e retorna sem criar nada', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue({
      cnpj: '20147617000141',
      razaoSocial: 'JAMEF',
      nomeFantasia: 'JAMEF',
      icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    });
    prismaMocks.companyFindFirst.mockResolvedValue({
      id: 'comp-1',
      leads: [{ id: 'lead-old' }],
    });
    const res = await approveToPipeline('org-1', '20.147.617/0001-41', 'user-1');
    expect(res.lead.id).toBe('lead-old');
    expect(prismaMocks.companyCreate).not.toHaveBeenCalled();
    expect(prismaMocks.leadCreate).not.toHaveBeenCalled();
    // busca normalizada sem pontuação
    expect(prismaMocks.companyFindFirst.mock.calls[0][0].where.cnpj).toBe('20147617000141');
  });

  it('cria Company + Lead quando não existe (temperatura Quente para ICP alto)', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue({
      cnpj: '20147617000141',
      razaoSocial: 'JAMEF TRANSPORTES LTDA',
      nomeFantasia: 'JAMEF',
      cnaePrincipal: '4930202',
      cnaePrincipalDescricao: 'Transporte',
      municipioNome: 'Belo Horizonte',
      uf: 'MG',
      cep: '30130000',
      capitalSocial: '15000000.00',
      icpTier: MarketIntelligenceIcpTier.ALTO,
    });
    prismaMocks.companyCreate.mockResolvedValue({ id: 'comp-new', leads: [] });
    const res = await approveToPipeline('org-1', '20147617000141');
    expect(prismaMocks.companyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: 'org-1',
          cnpj: '20147617000141',
          enrichmentSource: 'MarketIntelligenceCatalog',
        }),
      }),
    );
    expect(prismaMocks.leadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ temperature: 'Quente', owner: 'SDR' }),
      }),
    );
    expect(res.message).toContain('aprovados');
  });

  it('trata race condition P2002 buscando a company recém-criada', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue({
      cnpj: '20147617000141',
      razaoSocial: 'JAMEF',
      icpTier: MarketIntelligenceIcpTier.MUITO_ALTO,
    });
    prismaMocks.companyFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'comp-race', leads: [{ id: 'lead-race' }] });
    prismaMocks.companyCreate.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['cnpj'] } }),
    );
    const res = await approveToPipeline('org-1', '20147617000141');
    expect(res.company.id).toBe('comp-race');
    expect(prismaMocks.companyFindFirst).toHaveBeenCalledTimes(2);
  });

  it('P2002 sem company recuperável → 409', async () => {
    prismaMocks.marketIntelligenceCompanyFindFirst.mockResolvedValue({
      cnpj: '20147617000141',
      razaoSocial: 'JAMEF',
    });
    prismaMocks.companyFindFirst.mockResolvedValue(null);
    prismaMocks.companyCreate.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['cnpj'] } }),
    );
    await expect(approveToPipeline('org-1', '20147617000141')).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

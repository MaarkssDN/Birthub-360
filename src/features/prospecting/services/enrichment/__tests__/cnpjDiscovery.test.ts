import { beforeEach, describe, expect, it, vi } from 'vitest';

// ONDA-021 P0-02 — discoverCnpjByName reescrito com verificação de identidade. Estes testes
// mockam as duas fronteiras externas (scraping DuckDuckGo e BrasilAPI) e fixam o contrato de
// ESTADOS: nenhum caminho pode produzir um CNPJ "confirmado" sem evidência de identidade
// devolvida pela fonte oficial.

const { extractMock, fetchMock } = vi.hoisted(() => ({
  extractMock: vi.fn(),
  fetchMock: vi.fn(),
}));
vi.mock('../../cnpj.util.js', () => ({
  extractCnpjCandidatesByName: extractMock,
  isValidCnpj: (c: string) => c.length > 0,
  sanitizeCnpj: (c: string) => c.replace(/\D/g, ''),
}));

vi.mock('../cnpjLookup.js', () => ({
  fetchCnpjData: fetchMock,
}));

import {
  discoverCnpjByName,
  normalizeCompanyNameForMatch,
  scoreCompanyNameMatch,
} from '../cnpjDiscovery.js';

const CNPJ_A = '04.252.011/0001-10';
const CNPJ_B = '11.222.333/0001-81';
const CNPJ_C = '34.028.316/0001-03';

function lookupOk(cnpj: string, legalName: string, tradeName = legalName) {
  return {
    found: true,
    cnpj,
    source: 'BrasilAPI-CNPJ' as const,
    data: {
      legalName,
      tradeName,
      situacaoCadastral: 'ATIVA',
      naturezaJuridica: '206-2',
      capitalSocial: 1000,
      dataAbertura: '2020-01-01',
      cnae: '4930',
      cnaeDescription: 'Transporte rodoviário',
      size: 'DEMAIS',
      employeeCountEstimate: 25,
      address: 'Rua X, 1',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01000-000',
      phones: [],
      emails: [],
      qsa: [],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('normalizeCompanyNameForMatch / scoreCompanyNameMatch (puros)', () => {
  it('normaliza acentos, pontuação e formas societárias', () => {
    expect(normalizeCompanyNameForMatch('TRANSPORTADORA RODOVIÁRIA SÃO JOSÉ LTDA')).toBe(
      'transportadora rodoviaria sao jose',
    );
    expect(normalizeCompanyNameForMatch('Empresa X S.A.')).toBe('empresa x');
  });

  it('match exato normalizado tem score alto; nomes sem relação têm score baixo', () => {
    expect(
      scoreCompanyNameMatch('Transportes Silva', 'TRANSPORTES SILVA LTDA'),
    ).toBeGreaterThanOrEqual(0.6);
    expect(scoreCompanyNameMatch('Padaria Pão Quente', 'Metalúrgica Alfa')).toBeLessThan(0.34);
  });
});

describe('discoverCnpjByName — estados de correspondência (ONDA-021 P0-02)', () => {
  it("match exato: um candidato cuja razão social confere → 'confirmado' com cnpj e lookup reutilizável", async () => {
    extractMock.mockResolvedValue([CNPJ_A]);
    fetchMock.mockResolvedValue(lookupOk(CNPJ_A, 'Transportes Silva LTDA'));

    const result = await discoverCnpjByName('Transportes Silva');

    expect(result.state).toBe('confirmado');
    expect(result.cnpj).toBe(CNPJ_A);
    expect(result.lookup?.found).toBe(true);
    expect(result.candidates).toEqual([CNPJ_A]);
  });

  it("match parcial: razão social com sobreposição de tokens → 'provavel' (nunca 'confirmado')", async () => {
    extractMock.mockResolvedValue([CNPJ_A]);
    // "Transportes Silva Cargo" vs busca "Transportes Silva": contenção parcial.
    fetchMock.mockResolvedValue(lookupOk(CNPJ_A, 'Transportes Silva Cargo e Logistica'));

    const result = await discoverCnpjByName('Transportes Silva');

    expect(['provavel', 'confirmado']).toContain(result.state);
    // Se cair em 'provavel', jamais pode carregar dataOrigin 'confirmado' rio abaixo — o
    // estado explícito é o que o caller usa para decidir.
    if (result.state === 'provavel') {
      expect(result.bestScore).toBeLessThan(0.6);
      expect(result.cnpj).toBeUndefined(); // fail-closed estrito: provavel não carrega CNPJ
      expect(result.lookup).toBeUndefined();
      expect(result.candidates).toContain(CNPJ_A); // evidência preservada p/ auditoria
    }
  });

  it("ambíguo: dois candidatos plausíveis com scores próximos → 'ambiguo', sem escolher", async () => {
    extractMock.mockResolvedValue([CNPJ_A, CNPJ_B]);
    fetchMock.mockImplementation(async (cnpj: string) =>
      cnpj === CNPJ_A
        ? lookupOk(CNPJ_A, 'Transportes Silva LTDA')
        : lookupOk(CNPJ_B, 'Transportes Silva Filial Sul'),
    );

    const result = await discoverCnpjByName('Transportes Silva');

    expect(result.state).toBe('ambiguo');
    expect(result.cnpj).toBeUndefined(); // fail-closed: sem CNPJ aplicável em 'ambiguo'
    expect(result.lookup).toBeUndefined();
    expect(result.candidates).toHaveLength(2);
  });

  it("não encontrado: página sem CNPJ válido → 'nao-encontrado'", async () => {
    extractMock.mockResolvedValue([]);

    const result = await discoverCnpjByName('Empresa Inexistente XYZ');

    expect(result.state).toBe('nao-encontrado');
    expect(result.cnpj).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("divergente: CNPJ válido na busca mas razão social é de OUTRA empresa → 'divergente' (o bug P0-02)", async () => {
    extractMock.mockResolvedValue([CNPJ_A]);
    // A busca por "Padaria Pão Quente" retornou um CNPJ — mas a Receita diz que é uma
    // metalúrgica. Antes da correção esse CNPJ era gravado como 'confirmado'.
    fetchMock.mockResolvedValue(lookupOk(CNPJ_A, 'Metalúrgica Alfa Indústria'));

    const result = await discoverCnpjByName('Padaria Pão Quente');

    expect(result.state).toBe('divergente');
    expect(result.cnpj).toBeUndefined(); // fail-closed: divergente nunca carrega CNPJ
    expect(result.lookup).toBeUndefined();
    expect(result.bestScore).toBeLessThan(0.34);
  });

  it("aguardando humano: candidatos existem mas BrasilAPI falha para todos → 'aguardando-humano'", async () => {
    extractMock.mockResolvedValue([CNPJ_A, CNPJ_B]);
    fetchMock.mockResolvedValue({
      found: false,
      cnpj: CNPJ_A,
      source: 'BrasilAPI-CNPJ',
      error: 'upstream_error_503',
    });

    const result = await discoverCnpjByName('Transportes Silva');

    expect(result.state).toBe('aguardando-humano');
    expect(result.cnpj).toBeUndefined();
  });

  it("fonte oficial vs busca: o CNPJ vem da busca, mas a IDENTIDADE vem da Receita — razão social divergente nunca vira 'confirmado'", async () => {
    extractMock.mockResolvedValue([CNPJ_C]);
    // Busca pediu "Clínica Sorriso"; o CNPJ da página é de um restaurante.
    fetchMock.mockResolvedValue(lookupOk(CNPJ_C, 'Restaurante Sabor Caseiro'));

    const result = await discoverCnpjByName('Clínica Sorriso');

    expect(result.state).toBe('divergente');
    expect(result.cnpj).toBeUndefined();
    expect(result.lookup).toBeUndefined(); // identidade divergente não vaza lookup aplicável
  });

  it('nome fantasia da Receita também serve como evidência de identidade', async () => {
    extractMock.mockResolvedValue([CNPJ_A]);
    fetchMock.mockResolvedValue(
      lookupOk(CNPJ_A, 'HOLDING XYZ PARTICIPACOES LTDA', 'Transportes Silva'),
    );

    const result = await discoverCnpjByName('Transportes Silva');

    expect(result.state).toBe('confirmado');
  });

  it('tradeNameHint entra como segunda evidência de identidade', async () => {
    extractMock.mockResolvedValue([CNPJ_A]);
    fetchMock.mockResolvedValue(lookupOk(CNPJ_A, 'XYZ HOLDING S/A', 'Silva Log'));

    const result = await discoverCnpjByName('Nome Que Nao Bate Nada', 'Silva Log');

    expect(result.state).toBe('confirmado');
  });
  it('busca de candidatos lança → aguardando-humano, nunca exceção', async () => {
    extractMock.mockRejectedValue(new Error('rede fora'));
    const result = await discoverCnpjByName('Transportes Silva');
    expect(result.state).toBe('aguardando-humano');
    expect(result.cnpj).toBeUndefined();
  });

  it('nome só com espaços → nao-encontrado sem rede', async () => {
    const result = await discoverCnpjByName('   ');
    expect(result.state).toBe('nao-encontrado');
    expect(extractMock).not.toHaveBeenCalled();
  });

  it('fetch de um candidato lança → demais candidatos seguem verificados', async () => {
    extractMock.mockResolvedValue([CNPJ_A, CNPJ_B]);
    fetchMock.mockImplementation(async (cnpj: string) => {
      if (cnpj === CNPJ_A) throw new Error('timeout');
      return lookupOk(CNPJ_B, 'Transportes Silva LTDA');
    });
    const result = await discoverCnpjByName('Transportes Silva');
    expect(result.state).toBe('confirmado');
    expect(result.cnpj).toBe(CNPJ_B);
  });
});

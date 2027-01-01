/**
 * Validação de resposta BrasilAPI (58 ELISA, FIX-ERP-ENRIQUECIMENTO-2):
 * payload malformado não derruba a função nem fabrica dado; porte desconhecido
 * não vira o maior porte; CEP sem forma mínima não é found.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  fetchCepData,
  fetchCnpjData,
} from '@/features/prospecting/services/enrichment/cnpjLookup';

const CNPJ = '11222333000181';

function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchCnpjData — validação de payload', () => {
  it('qsa não-array não derruba e porte desconhecido não inventa funcionários', async () => {
    mockFetch({
      cnpj: CNPJ,
      razao_social: 'EMPRESA TESTE LTDA',
      nome_fantasia: 'Teste',
      codigo_porte: 99,
      qsa: 'inesperado',
      capital_social: 1000,
      cnae_fiscal: 6201501,
    });
    const result = await fetchCnpjData(CNPJ);
    expect(result.found).toBe(true);
    expect(result.data?.qsa).toEqual([]);
    expect(result.data?.employeeCountEstimate).toBeNull();
  });

  it('capital_social não-numérico é invalid_response, não dado gravável', async () => {
    mockFetch({ cnpj: CNPJ, razao_social: 'EMPRESA TESTE LTDA', capital_social: 'muito' });
    const result = await fetchCnpjData(CNPJ);
    expect(result.found).toBe(false);
    expect(result.error).toBe('invalid_response');
  });

  it('itens inválidos do QSA são filtrados, válidos preservados', async () => {
    mockFetch({
      cnpj: CNPJ,
      razao_social: 'EMPRESA TESTE LTDA',
      codigo_porte: 3,
      qsa: [null, { nome_socio: 42 }, { nome_socio: 'MARIA', qualificacao_socio: 'Sócia' }],
    });
    const result = await fetchCnpjData(CNPJ);
    expect(result.data?.qsa).toEqual([{ nome: 'MARIA', qualificacao: 'Sócia' }]);
    expect(result.data?.employeeCountEstimate).toBe(25);
  });
});

describe('fetchCepData — forma mínima', () => {
  it('corpo vazio não é found', async () => {
    mockFetch({});
    await expect(fetchCepData('01310100')).resolves.toEqual({
      found: false,
      source: 'BrasilAPI-CEP',
    });
  });

  it('endereço com cidade/UF é found', async () => {
    mockFetch({ street: 'Av. Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' });
    const result = await fetchCepData('01310100');
    expect(result.found).toBe(true);
    expect(result.city).toBe('São Paulo');
  });
});

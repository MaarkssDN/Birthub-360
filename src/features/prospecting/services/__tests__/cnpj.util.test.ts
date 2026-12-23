import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '../../../../lib/http.js';
import {
  extractCnpjCandidatesByName,
  formatCnpj,
  isValidCnpj,
  sanitizeCnpj,
  toDeterministicCnpj,
} from '../cnpj.util.js';

vi.mock('../../../../lib/http.js', () => ({ fetchWithTimeout: vi.fn() }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function validCnpj(base12: string): string {
  const digit = (digits: string, weights: number[]) => {
    const sum = weights.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const d1 = digit(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digit(base12 + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const full = `${base12}${d1}${d2}`;
  return `${full.slice(0, 2)}.${full.slice(2, 5)}.${full.slice(5, 8)}/${full.slice(8, 12)}-${full.slice(12)}`;
}

describe('extractCnpjCandidatesByName — limites (FIX-PROSPECCAO-11)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('nome só-espaços não chama a rede', async () => {
    await expect(extractCnpjCandidatesByName('   ')).resolves.toEqual([]);
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('limita candidatos retornados', async () => {
    const cnpjs = Array.from({ length: 25 }, (_, i) => validCnpj(String(100000000000 + i * 137)));
    vi.mocked(fetchWithTimeout).mockResolvedValue({
      ok: true,
      text: async () => cnpjs.join(' '),
    } as never);
    const result = await extractCnpjCandidatesByName('Empresa Exemplo');
    expect(result).toHaveLength(10);
  });
});

describe('CNPJ copiado fullwidth/invisível (FIX-PROSPECCAO-42)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('normaliza, valida e formata a variante copiada como a forma limpa', () => {
    const copied = '００．０００．０００／０００１\u200b-９１';
    expect(sanitizeCnpj(copied)).toBe('00000000000191');
    expect(isValidCnpj(copied)).toBe(true);
    expect(formatCnpj(copied)).toBe('00.000.000/0001-91');
    expect(toDeterministicCnpj(copied)).toBe('00000000000191');
    expect(isValidCnpj('００００００００００００００')).toBe(false);
    expect(toDeterministicCnpj('\u200b\ufeff')).toBeNull();
  });

  it('nome só-invisível não chama a rede e nome copiado consulta a forma limpa', async () => {
    await expect(extractCnpjCandidatesByName('\u200b\ufeff')).resolves.toEqual([]);
    expect(fetchWithTimeout).not.toHaveBeenCalled();

    vi.mocked(fetchWithTimeout).mockResolvedValue({
      ok: true,
      text: async () => '００．０００．０００／０００１-９１ e 00.000.000/0001-91',
    } as never);
    await expect(extractCnpjCandidatesByName('Ｅｍｐｒｅｓａ\u200b Exemplo')).resolves.toEqual([
      '00.000.000/0001-91',
    ]);
    expect(vi.mocked(fetchWithTimeout).mock.calls[0][0]).toContain(
      encodeURIComponent('Empresa Exemplo cnpj'),
    );
  });
});

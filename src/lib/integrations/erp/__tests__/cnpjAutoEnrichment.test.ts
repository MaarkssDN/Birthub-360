import { describe, expect, it } from 'vitest';
import { decideCnpjAutoEnrichment } from '../cnpjAutoEnrichment.js';

// CNPJs sintéticos com dígitos verificadores válidos (algoritmo oficial,
// src/lib/cnpj.ts) — nenhum dado real de empresa.
const CNPJ_A = '20540912000163';
const CNPJ_A_FORMATTED = '20.540.912/0001-63';
const CNPJ_B = '11222333000181';
const CNPJ_INVALID_CHECK_DIGIT = '20540912000108';

describe('decideCnpjAutoEnrichment (N55)', () => {
  it('CNPJ válido adicionado a empresa sem CNPJ dispara com force', () => {
    expect(decideCnpjAutoEnrichment(null, CNPJ_A_FORMATTED)).toEqual({
      shouldEnrich: true,
      cnpj: CNPJ_A,
      reason: 'cnpj-adicionado',
      force: true,
    });
  });

  it('CNPJ corrigido para outro válido dispara com force (cache é da identidade antiga)', () => {
    expect(decideCnpjAutoEnrichment(CNPJ_A, CNPJ_B)).toEqual({
      shouldEnrich: true,
      cnpj: CNPJ_B,
      reason: 'cnpj-alterado',
      force: true,
    });
  });

  it('CNPJ anterior inválido (legado) + novo válido conta como adicionado', () => {
    expect(decideCnpjAutoEnrichment('123', CNPJ_A)).toMatchObject({
      shouldEnrich: true,
      reason: 'cnpj-adicionado',
    });
  });

  it('mesmo CNPJ com formatação diferente não redispara provider', () => {
    expect(decideCnpjAutoEnrichment(CNPJ_A, CNPJ_A_FORMATTED)).toEqual({
      shouldEnrich: false,
      reason: 'cnpj-inalterado',
    });
  });

  it('remover o CNPJ não dispara enriquecimento', () => {
    expect(decideCnpjAutoEnrichment(CNPJ_A, null)).toEqual({
      shouldEnrich: false,
      reason: 'cnpj-removido',
    });
    expect(decideCnpjAutoEnrichment(CNPJ_A, '')).toEqual({
      shouldEnrich: false,
      reason: 'cnpj-removido',
    });
  });

  it('CNPJ inválido nunca dispara (não consome fonte externa)', () => {
    expect(decideCnpjAutoEnrichment(null, CNPJ_INVALID_CHECK_DIGIT)).toEqual({
      shouldEnrich: false,
      reason: 'cnpj-ausente-ou-invalido',
    });
    expect(decideCnpjAutoEnrichment(undefined, undefined)).toEqual({
      shouldEnrich: false,
      reason: 'cnpj-ausente-ou-invalido',
    });
  });
});

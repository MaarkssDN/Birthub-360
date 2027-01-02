import { describe, expect, it } from 'vitest';
import { clampQueryLimit, DEFAULT_QUERY_LIMIT, MAX_QUERY_LIMIT } from '../../../../src/shared/http/queryLimit';

// CRM-010: LeadController/ContactController/CompanyController compartilham este helper para que
// o cap de `limit` não volte a divergir entre os três controllers.
// Evidência: docs/audits/repository-debt-audit/agents/CRM.md (CRM-010).
describe('clampQueryLimit', () => {
  it('limita um valor acima do teto ao MAX_QUERY_LIMIT', () => {
    expect(clampQueryLimit('99999')).toBe(MAX_QUERY_LIMIT);
  });

  it('preserva um valor razoável dentro do teto', () => {
    expect(clampQueryLimit('30')).toBe(30);
  });

  it('usa o padrão quando o parâmetro está ausente', () => {
    expect(clampQueryLimit(undefined)).toBe(DEFAULT_QUERY_LIMIT);
  });

  it('usa o padrão quando o parâmetro não é numérico', () => {
    expect(clampQueryLimit('abc')).toBe(DEFAULT_QUERY_LIMIT);
  });

  it('usa o padrão quando o parâmetro é zero ou negativo', () => {
    expect(clampQueryLimit('0')).toBe(DEFAULT_QUERY_LIMIT);
    expect(clampQueryLimit('-5')).toBe(DEFAULT_QUERY_LIMIT);
  });

  it('ignora valores que não são string (array/objeto de query tamperada)', () => {
    expect(clampQueryLimit(['100', '200'])).toBe(DEFAULT_QUERY_LIMIT);
    expect(clampQueryLimit({ malicious: true })).toBe(DEFAULT_QUERY_LIMIT);
  });

  it('aceita exatamente o teto sem alterar', () => {
    expect(clampQueryLimit(String(MAX_QUERY_LIMIT))).toBe(MAX_QUERY_LIMIT);
  });
});

import { clampQueryPage } from '../../../../src/shared/http/queryLimit';

describe('clampQueryPage — paginação negativa/inválida não chega ao Prisma (skip negativo = 500)', () => {
  it.each([
    ['-656', 1],
    ['0', 1],
    ['abc', 1],
    [undefined, 1],
    [['2', '3'], 1],
    ['3', 3],
    ['99999999999', 100000],
  ])('%j → %i', (raw, expected) => {
    expect(clampQueryPage(raw)).toBe(expected);
  });
});

import { clampQueryOffset, MAX_QUERY_OFFSET } from '../../../../src/shared/http/queryLimit';

describe('validação estrita de paginação (2ª frente backend/contratos, fundida ao FIX-LEADS-48)', () => {
  it.each(['10abc', '1.5', '1e3', '+10', '-10', '0x10', ''])(
    'limit %j não é inteiro decimal estrito → padrão, sem parse parcial',
    (raw) => {
      expect(clampQueryLimit(raw)).toBe(DEFAULT_QUERY_LIMIT);
      expect(clampQueryPage(raw)).toBe(1);
      expect(clampQueryOffset(raw)).toBe(0);
    },
  );

  it('preserva a limpeza de cópia da main: fullwidth, zero-width e bordas', () => {
    expect(clampQueryLimit('２５')).toBe(25);
    expect(clampQueryPage('２')).toBe(2);
    expect(clampQueryLimit(' 10 ')).toBe(10);
  });

  it('aceita zeros à esquerda e inteiro number interno seguro', () => {
    expect(clampQueryLimit('00030')).toBe(30);
    expect(clampQueryLimit(30)).toBe(30);
    expect(clampQueryPage(3)).toBe(3);
  });

  it('rejeita number fracionário/negativo/NaN de chamador interno', () => {
    expect(clampQueryLimit(1.5)).toBe(DEFAULT_QUERY_LIMIT);
    expect(clampQueryLimit(-5)).toBe(DEFAULT_QUERY_LIMIT);
    expect(clampQueryLimit(Number.NaN)).toBe(DEFAULT_QUERY_LIMIT);
  });

  it('respeita default/teto próprios da rota sem mudar o contrato global', () => {
    expect(clampQueryLimit(undefined, { defaultLimit: 200, maxLimit: 200 })).toBe(200);
    expect(clampQueryLimit('99999', { defaultLimit: 200, maxLimit: 200 })).toBe(200);
    expect(clampQueryLimit('-5', { defaultLimit: 200, maxLimit: 200 })).toBe(200);
    // defaultLimit posicional histórico segue aceito.
    expect(clampQueryLimit(undefined, 200)).toBe(200);
  });

  it('offset: válido preserva, gigante limita ao teto', () => {
    expect(clampQueryOffset('40')).toBe(40);
    expect(clampQueryOffset('99999999999999999999')).toBe(MAX_QUERY_OFFSET);
    expect(clampQueryLimit('99999999999999999999')).toBe(MAX_QUERY_LIMIT);
  });
});

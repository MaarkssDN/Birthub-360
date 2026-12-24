import { describe, expect, it } from 'vitest';
import type { Lead } from '../../types.js';
import type { EvidenceRecord } from '../evidence.js';
import {
  buildLeadEvidenceContext,
  computePersonalizationLevel,
  formatEvidenceContextForPrompt,
} from '../leadEvidenceContext.js';

/**
 * FIX-PROSPECCAO-22 (Squad H40) — só Base A sintética: o `value` da
 * evidência gravada é `unknown` (round-trip JSON); objeto/array/booleano
 * 'verified' passava no filtro de fato confirmado e `String(value)`
 * entregava "[object Object]"/"true" ao prompt como fato verificado,
 * ainda inflando o nível de personalização.
 */
function syntheticLead(): Lead {
  return {
    id: 'lead-sintetico-22',
    name: 'Empresa Sintetica LTDA',
    address: 'Rua Sintetica, 100',
    phone: '',
    website: '',
    domain: 'sintetica.example',
    rating: 0,
    total_ratings: 0,
    requirement_evaluations: [
      {
        criterion: 'segmento',
        type: 'HARD_FILTER',
        expected: 'SaaS',
        observed: ' SaaS ',
        status: 'matched',
        source: 'sintetico',
        reason: 'sintetico',
        weight: 1,
      },
      {
        criterion: 'funcionarios',
        type: 'HARD_FILTER',
        expected: 50,
        observed: Number.NaN,
        status: 'matched',
        source: 'sintetico',
        reason: 'sintetico',
        weight: 1,
      },
    ],
  } as Lead;
}

function verifiedEvidence(field: string, value: unknown): EvidenceRecord {
  return {
    field,
    value,
    provider: 'sintetico',
    retrievedAt: '2026-12-17T00:00:00.000Z',
    confidence: 0.95,
    verificationStatus: 'verified',
  };
}

describe('buildLeadEvidenceContext (FIX-PROSPECCAO-22)', () => {
  it('não entrega objeto/array/booleano verified como fato confirmado ao prompt', () => {
    const context = buildLeadEvidenceContext(syntheticLead(), undefined, [
      verifiedEvidence('qsa', [{ nome_socio: 'Socio Sintetico' }]),
      verifiedEvidence('capital_social', { valor: 100000 }),
      verifiedEvidence('cnpj_consultado', true),
      verifiedEvidence('situacao_cadastral', ' ATIVA '),
    ]);

    expect(context.confirmedFacts).toEqual({
      segmento: 'SaaS',
      situacao_cadastral: 'ATIVA',
    });
    const block = formatEvidenceContextForPrompt(context);
    expect(block).not.toContain('[object Object]');
    expect(block).not.toContain('true');
    expect(block).not.toContain('NaN');
    // 2 fatos reais = medium; os 3 não-escalares não inflam para high.
    expect(computePersonalizationLevel(context)).toBe('medium');
  });

  it('mantém número finito e string preenchida como fato, descarta branco', () => {
    const context = buildLeadEvidenceContext(syntheticLead(), undefined, [
      verifiedEvidence('capital_social', 100000),
      verifiedEvidence('razao_social', '   '),
    ]);

    expect(context.confirmedFacts.capital_social).toBe('100000');
    expect(context.confirmedFacts.razao_social).toBeUndefined();
  });
});

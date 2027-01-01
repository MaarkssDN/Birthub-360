import { describe, expect, it } from 'vitest';
import { buildCnpjEvidence, buildDecisionMakerEvidence } from '../evidence.js';

/**
 * FIX-PROSPECCAO-20 (Squad H40) — só Base A sintética: campo só com
 * espaços vindo do provider passava no filtro de "preenchido" e virava
 * evidência 'verified' (CNPJ) / 'unverified' (decisor), creditando ponto
 * no Data Quality Score por um campo em branco.
 */
describe('buildCnpjEvidence (FIX-PROSPECCAO-20)', () => {
  it('não gera evidência verified para campo só com espaços', () => {
    const evidences = buildCnpjEvidence({
      razao_social: '   ',
      situacao_cadastral: 'ATIVA',
      cnae_fiscal_descricao: '\t ',
      capital_social: '100000',
    });
    expect(evidences.map((e) => e.field)).toEqual(['situacao_cadastral', 'capital_social']);
    expect(evidences.every((e) => e.verificationStatus === 'verified')).toBe(true);
  });

  it('mantém campo preenchido e descarta ausente/vazio como antes', () => {
    const evidences = buildCnpjEvidence({
      razao_social: 'Empresa Sintetica LTDA',
      cnae_fiscal_descricao: '',
    });
    expect(evidences.map((e) => e.field)).toEqual(['razao_social']);
  });
});

describe('buildDecisionMakerEvidence (FIX-PROSPECCAO-20)', () => {
  it('não gera evidência unverified para nome/email só com espaços', () => {
    const evidences = buildDecisionMakerEvidence(
      {
        name: '  ',
        title: 'Diretora Sintetica',
        email: ' ',
        linkedin: 'https://linkedin.example/sintetica',
      },
      'apollo',
    );
    expect(evidences.map((e) => e.field)).toEqual([
      'decision_maker_title',
      'decision_maker_linkedin',
    ]);
  });
});

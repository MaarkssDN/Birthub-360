import { describe, expect, it } from 'vitest';
import {
  B2_04R1_SYNTHETIC_CORPUS_PROPOSAL,
  validateB204R1Proposal,
} from '../../evals/rag-baseline/corpus-proposal.js';
import { runSyntheticRagBaseline } from '../../evals/rag-baseline/runner.js';

describe('73 Numa — B2-04.R1 proposta corpus/parâmetros só sintético (item 5)', () => {
  it('proposta interna pronta: sintética, sem promoção, validação Ória pendente', () => {
    const proposal = B2_04R1_SYNTHETIC_CORPUS_PROPOSAL;
    expect(proposal.syntheticOnly).toBe(true);
    expect(proposal.canPromote).toBe(false);
    expect(proposal.owners).toEqual(['Mina 79', 'Numa 73']);
    expect(proposal.validator).toContain('Ória');
    expect(proposal.validationChannel).toContain('HYPERION');
    expect(proposal.validationStatus).toBe('pendente-oria');
    expect(proposal.dataset.version.startsWith('synthetic-')).toBe(true);
    expect(validateB204R1Proposal(proposal)).toEqual({ ok: true, errors: [] });
  });

  it('dataset proposto executa no runner sintético e nunca promove', () => {
    const result = runSyntheticRagBaseline({
      method: B2_04R1_SYNTHETIC_CORPUS_PROPOSAL.parameters.method,
      codeSha: null,
      dataset: B2_04R1_SYNTHETIC_CORPUS_PROPOSAL.dataset,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.canPromote).toBe(false);
      expect(result.aggregate.reconciled).toBe(true);
      expect(result.aggregate.veto).toBe(false);
    }
  });

  it('parâmetros/critérios propostos são explícitos e recusam corpus real', () => {
    const { parameters, acceptanceCriteria } = B2_04R1_SYNTHETIC_CORPUS_PROPOSAL;
    expect(parameters.topK).toBeGreaterThan(0);
    expect(parameters.maxDistractorContamination).toBeGreaterThanOrEqual(0);
    expect(parameters.maxDistractorContamination).toBeLessThanOrEqual(1);
    expect(acceptanceCriteria.length).toBeGreaterThan(0);
    const real = {
      ...B2_04R1_SYNTHETIC_CORPUS_PROPOSAL,
      dataset: { version: 'golden-real-v1', queries: [] },
    };
    const validation = validateB204R1Proposal(real);
    expect(validation.ok).toBe(false);
    expect(validation.errors.map((e) => e.field)).toContain('datasetVersion');
  });
});

import { describe, expect, it } from 'vitest';
import {
  runSyntheticRagBaseline,
  SYNTHETIC_RAG_DATASET,
} from '../../evals/rag-baseline/runner.js';

const SHA40 = 'b'.repeat(40);

describe('73 Numa — runner sintético RAG (item 4, baseline mantida)', () => {
  it('executa só dados sintéticos e nunca promove sem corpus real', () => {
    const result = runSyntheticRagBaseline({
      method: 'hybrid-rrf',
      codeSha: SHA40,
      dataset: SYNTHETIC_RAG_DATASET,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.syntheticOnly).toBe(true);
      expect(result.canPromote).toBe(false);
      expect(result.promotionBlockedReason).toContain('corpus real');
      expect(result.queries).toBe(SYNTHETIC_RAG_DATASET.queries.length);
      expect(result.aggregate.reconciled).toBe(true);
      expect(result.aggregate.veto).toBe(false);
      expect(result.distractorContamination).toBeGreaterThanOrEqual(0);
      expect(result.distractorContamination).toBeLessThanOrEqual(1);
      for (const entry of result.aggregate.entries) {
        expect(entry.denominator).toBe(result.aggregate.totalCandidates);
      }
    }
  });

  it('recusa dataset não-sintético (corpus real/pago fora desta frente)', () => {
    const result = runSyntheticRagBaseline({
      method: 'hybrid-rrf',
      codeSha: SHA40,
      dataset: { version: 'golden-v1', queries: SYNTHETIC_RAG_DATASET.queries },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.canPromote).toBe(false);
      expect(result.errors.map((e) => e.field)).toContain('datasetVersion');
    }
  });

  it('candidato sem tipo veta e contaminação sem dados é null, nunca 0 coagido', () => {
    const vetoed = runSyntheticRagBaseline({
      method: 'hybrid-rrf',
      codeSha: null,
      dataset: {
        version: 'synthetic-veto',
        queries: [{ id: 'q1', candidates: [{ category: 'relevant' }, {}] }],
      },
    });
    expect(vetoed.ok).toBe(true);
    if (vetoed.ok) {
      expect(vetoed.aggregate.veto).toBe(true);
      expect(vetoed.canPromote).toBe(false);
    }
    const empty = runSyntheticRagBaseline({
      method: 'hybrid-rrf',
      codeSha: null,
      dataset: { version: 'synthetic-empty', queries: [{ id: 'q1', candidates: [] }] },
    });
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(empty.distractorContamination).toBeNull();
  });

  it('method/codeSha inválidos reprovam nomeando campo, sem lançar', () => {
    for (const input of [
      { method: '  ', codeSha: SHA40, dataset: SYNTHETIC_RAG_DATASET },
      { method: 'hybrid-rrf', codeSha: 'curto', dataset: SYNTHETIC_RAG_DATASET },
      null,
      42,
    ]) {
      expect(() => runSyntheticRagBaseline(input)).not.toThrow();
      expect(runSyntheticRagBaseline(input).ok).toBe(false);
    }
  });
});

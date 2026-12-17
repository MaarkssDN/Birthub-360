import { describe, expect, it } from 'vitest';
import {
  calibrateSemanticThreshold,
  evaluateRetrieval,
} from '../../../../src/features/knowledge/retrieval-evaluation.js';
import type { SearchHit } from '../../../../src/features/knowledge/knowledge.types.js';

function hit(documentId: string, similarity: number | null, keyword = false): SearchHit {
  return {
    chunkId: `chunk-${documentId}`,
    documentId,
    documentTitle: documentId,
    content: 'trecho',
    chunkIndex: 0,
    matchedBy: keyword ? ['keyword'] : ['semantic'],
    similarity,
    score: 1,
  };
}

describe('retrieval evaluation', () => {
  it('mede recall, MRR, abstenção e precisão de citação', () => {
    const metrics = evaluateRetrieval([
      {
        id: 'a',
        query: 'manual',
        relevantDocumentIds: ['doc-a', 'doc-b'],
        hits: [hit('doc-x', 0.9), hit('doc-a', 0.8)],
      },
      { id: 'b', query: 'sem resposta', relevantDocumentIds: [], hits: [] },
    ]);
    expect(metrics.recallAtK).toBe(0.5);
    expect(metrics.meanReciprocalRank).toBe(0.5);
    expect(metrics.abstentionAccuracy).toBe(1);
    expect(metrics.citationPrecision).toBe(0.5);
  });

  it('calibra menor limiar que atinge precisão mínima preservando keyword', () => {
    const result = calibrateSemanticThreshold(
      [
        {
          id: 'a',
          query: 'manual',
          relevantDocumentIds: ['doc-a'],
          hits: [hit('doc-a', 0.72), hit('doc-x', 0.61), hit('doc-k', null, true)],
        },
      ],
      [0.5, 0.65, 0.75],
      0.5,
    );
    expect(result.threshold).toBe(0.65);
    expect(result.metrics.recallAtK).toBe(1);
  });
});

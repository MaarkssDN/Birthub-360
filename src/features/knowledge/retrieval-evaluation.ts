import type { SearchHit } from './knowledge.types.js';

/**
 * Avaliação offline do retrieval para calibrar gate/recall com golden dataset.
 * Não chama provedor nem banco: recebe hits já recuperados por caso rotulado.
 */
export interface RetrievalEvalCase {
  id: string;
  query: string;
  /** Documentos/chunks que devem ser recuperados. Vazio = caso de abstenção. */
  relevantDocumentIds: string[];
  hits: SearchHit[];
}

export interface RetrievalEvalMetrics {
  cases: number;
  answerableCases: number;
  abstentionCases: number;
  recallAtK: number;
  meanReciprocalRank: number;
  abstentionAccuracy: number;
  citationPrecision: number;
}

export function evaluateRetrieval(cases: RetrievalEvalCase[], k = 8): RetrievalEvalMetrics {
  const safeK = Math.min(50, Math.max(1, Math.trunc(k) || 8));
  const answerable = cases.filter((item) => item.relevantDocumentIds.length > 0);
  const abstention = cases.filter((item) => item.relevantDocumentIds.length === 0);

  let recallSum = 0;
  let reciprocalRankSum = 0;
  let citedHits = 0;
  let relevantCitedHits = 0;

  for (const item of answerable) {
    const relevant = new Set(item.relevantDocumentIds);
    const top = item.hits.slice(0, safeK);
    const found = new Set(top.filter((hit) => relevant.has(hit.documentId)).map((hit) => hit.documentId));
    recallSum += found.size / relevant.size;
    const firstRelevant = top.findIndex((hit) => relevant.has(hit.documentId));
    reciprocalRankSum += firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0;
    citedHits += top.length;
    relevantCitedHits += top.filter((hit) => relevant.has(hit.documentId)).length;
  }

  const correctAbstentions = abstention.filter((item) => item.hits.length === 0).length;
  return {
    cases: cases.length,
    answerableCases: answerable.length,
    abstentionCases: abstention.length,
    recallAtK: answerable.length ? recallSum / answerable.length : 0,
    meanReciprocalRank: answerable.length ? reciprocalRankSum / answerable.length : 0,
    abstentionAccuracy: abstention.length ? correctAbstentions / abstention.length : 1,
    citationPrecision: citedHits ? relevantCitedHits / citedHits : 0,
  };
}

export interface ThresholdCalibration {
  threshold: number;
  metrics: RetrievalEvalMetrics;
}

/**
 * Varre limiares semânticos sobre hits rotulados. Hit keyword é preservado (casamento
 * exato); hit só semântico abaixo do limiar é removido, como no gate de produção.
 * Escolhe o menor limiar que atinge a precisão mínima; se nenhum atinge, o de maior
 * precisão (desempate: maior recall, depois menor limiar).
 */
export function calibrateSemanticThreshold(
  cases: RetrievalEvalCase[],
  thresholds: number[] = [0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8],
  minCitationPrecision = 0.8,
  k = 8,
): ThresholdCalibration {
  const candidates = [...new Set(thresholds.filter(Number.isFinite))].sort((a, b) => a - b);
  if (candidates.length === 0) throw new Error('Informe ao menos um limiar finito para calibrar.');

  const evaluated = candidates.map((threshold) => ({
    threshold,
    metrics: evaluateRetrieval(
      cases.map((item) => ({
        ...item,
        hits: item.hits.filter(
          (hit) =>
            hit.matchedBy.includes('keyword') ||
            (hit.similarity != null && hit.similarity >= threshold),
        ),
      })),
      k,
    ),
  }));

  return (
    evaluated.find((item) => item.metrics.citationPrecision >= minCitationPrecision) ??
    [...evaluated].sort(
      (a, b) =>
        b.metrics.citationPrecision - a.metrics.citationPrecision ||
        b.metrics.recallAtK - a.metrics.recallAtK ||
        a.threshold - b.threshold,
    )[0]
  );
}

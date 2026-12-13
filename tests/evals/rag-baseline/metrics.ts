/**
 * Métricas determinísticas da linha de base RAG (sem juiz LLM).
 * São a linha oficial de comparação antes/depois do Docling: mesmo corpus,
 * mesmo gabarito, mesmo SHA ⇒ mesmos números.
 */
import type {
  BaselineDataset,
  BaselineRun,
  DeterministicMetrics,
  QuestionRun,
} from './interfaces';

function relevantIds(dataset: BaselineDataset, run: QuestionRun): Set<string> {
  const question = dataset.questions.find((q) => q.id === run.questionId);
  return new Set(question?.expectedDocumentIds ?? []);
}

export function hitAtK(dataset: BaselineDataset, run: QuestionRun, k: number): number {
  const relevant = relevantIds(dataset, run);
  if (relevant.size === 0) return 0;
  return run.contexts.slice(0, k).some((c) => relevant.has(c.documentId)) ? 1 : 0;
}

export function recallAtK(dataset: BaselineDataset, run: QuestionRun, k: number): number {
  const relevant = relevantIds(dataset, run);
  if (relevant.size === 0) return 0;
  const found = new Set(
    run.contexts
      .slice(0, k)
      .map((c) => c.documentId)
      .filter((id) => relevant.has(id)),
  );
  return found.size / relevant.size;
}

export function reciprocalRank(dataset: BaselineDataset, run: QuestionRun): number {
  const relevant = relevantIds(dataset, run);
  const index = run.contexts.findIndex((c) => relevant.has(c.documentId));
  return index === -1 ? 0 : 1 / (index + 1);
}

export function contextPrecision(dataset: BaselineDataset, run: QuestionRun): number {
  if (run.contexts.length === 0) return 0;
  const relevant = relevantIds(dataset, run);
  const hits = run.contexts.filter((c) => relevant.has(c.documentId)).length;
  return hits / run.contexts.length;
}

export function computeDeterministicMetrics(
  dataset: BaselineDataset,
  run: BaselineRun,
): DeterministicMetrics {
  const scored = run.runs.filter((r) => relevantIds(dataset, r).size > 0);
  const mean = (values: number[]): number =>
    values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
  return {
    questions: scored.length,
    hitAt1: mean(scored.map((r) => hitAtK(dataset, r, 1))),
    hitAt4: mean(scored.map((r) => hitAtK(dataset, r, 4))),
    hitAt8: mean(scored.map((r) => hitAtK(dataset, r, 8))),
    recallAt8: mean(scored.map((r) => recallAtK(dataset, r, 8))),
    mrr: mean(scored.map((r) => reciprocalRank(dataset, r))),
    contextPrecision: mean(scored.map((r) => contextPrecision(dataset, r))),
    ingestionFailureRate:
      dataset.documents.length === 0
        ? 0
        : run.ingestionFailures.length / dataset.documents.length,
  };
}

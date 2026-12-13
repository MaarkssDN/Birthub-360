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

/**
 * Fundamentação determinística da resposta: fração dos trechos-gabarito
 * presentes literalmente nos contextos recuperados. Não é faithfulness de
 * juiz (Ragas) — é o piso verificável sem modelo: se o trecho nem foi
 * recuperado, nenhuma resposta pode estar fundamentada nele.
 */
export function snippetGrounding(
  dataset: BaselineDataset,
  run: QuestionRun,
): number {
  const question = dataset.questions.find((q) => q.id === run.questionId);
  if (!question || question.expectedSnippets.length === 0) return 0;
  const corpus = run.contexts.map((c) => c.text).join('\n');
  const found = question.expectedSnippets.filter((s) => corpus.includes(s)).length;
  return found / question.expectedSnippets.length;
}

/**
 * Abstenção correta em pergunta sem resposta: a rodada lexical não gera
 * resposta, então o sinal é não haver contexto com score dominante —
 * aqui medimos se a resposta declarada reconhece a ausência.
 */
export function abstentionCorrect(run: QuestionRun): boolean {
  return /não consta/i.test(run.answer);
}

export interface AcceptanceVerdict {
  passed: boolean;
  failures: string[];
}

/** Avalia métricas contra os limiares declarados antes da comparação. */
export function evaluateAcceptance(
  metrics: DeterministicMetrics,
  thresholds: {
    minHitAt4: number;
    minRecallAt8: number;
    minMrr: number;
    minContextPrecision: number;
    maxIngestionFailureRate: number;
  },
): AcceptanceVerdict {
  const failures: string[] = [];
  if (metrics.hitAt4 < thresholds.minHitAt4) failures.push(`hitAt4 ${metrics.hitAt4} < ${thresholds.minHitAt4}`);
  if (metrics.recallAt8 < thresholds.minRecallAt8) failures.push(`recallAt8 ${metrics.recallAt8} < ${thresholds.minRecallAt8}`);
  if (metrics.mrr < thresholds.minMrr) failures.push(`mrr ${metrics.mrr} < ${thresholds.minMrr}`);
  if (metrics.contextPrecision < thresholds.minContextPrecision) {
    failures.push(`contextPrecision ${metrics.contextPrecision} < ${thresholds.minContextPrecision}`);
  }
  if (metrics.ingestionFailureRate > thresholds.maxIngestionFailureRate) {
    failures.push(`ingestionFailureRate ${metrics.ingestionFailureRate} > ${thresholds.maxIngestionFailureRate}`);
  }
  return { passed: failures.length === 0, failures };
}

export interface KindBreakdown {
  kind: string;
  questions: number;
  hitAt4: number;
  groundingMean: number;
}

/**
 * Quebra por tipo de pergunta: média global boa pode esconder um tipo
 * quebrado (ex.: tabela). Candidato que melhora a média piorando um tipo
 * aparece aqui, não some no agregado.
 */
export function breakdownByKind(
  dataset: BaselineDataset,
  run: BaselineRun,
): KindBreakdown[] {
  const kinds = [...new Set(dataset.questions.map((q) => q.kind))];
  return kinds.map((kind) => {
    const questions = dataset.questions.filter((q) => q.kind === kind);
    const runs = run.runs.filter((r) => questions.some((q) => q.id === r.questionId));
    const hit = runs.filter((r) => {
      const expected = new Set(
        questions.find((q) => q.id === r.questionId)?.expectedDocumentIds ?? [],
      );
      return r.contexts.slice(0, 4).some((c) => expected.has(c.documentId));
    }).length;
    const grounding =
      runs.length === 0
        ? 0
        : runs.reduce((sum, r) => sum + snippetGrounding(dataset, r), 0) / runs.length;
    return {
      kind,
      questions: questions.length,
      hitAt4: runs.length === 0 ? 0 : hit / runs.length,
      groundingMean: grounding,
    };
  });
}

/**
 * Contaminação por distrator: fração dos contextos recuperados (top-8)
 * vindos de documentos marcados como distratores. Precisão de contexto já
 * pune irrelevância genérica; esta métrica nomeia o veneno conhecido —
 * documento semanticamente parecido com fato errado.
 */
export function distractorContamination(
  dataset: BaselineDataset,
  run: BaselineRun,
): number {
  const distractors = new Set(
    dataset.documents.filter((d) => d.distractor).map((d) => d.id),
  );
  let total = 0;
  let contaminated = 0;
  for (const questionRun of run.runs) {
    for (const context of questionRun.contexts.slice(0, 8)) {
      total += 1;
      if (distractors.has(context.documentId)) contaminated += 1;
    }
  }
  return total === 0 ? 0 : contaminated / total;
}

/** Teto declarado de contaminação (R2): acima dele, aceite reprova. */
export function evaluateContamination(
  contamination: number,
  max: number,
): AcceptanceVerdict {
  return contamination > max
    ? { passed: false, failures: [`distractorContamination ${contamination} > ${max}`] }
    : { passed: true, failures: [] };
}

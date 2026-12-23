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
 * Baseline mínimo de avaliação RAG (H70-A / B2-01..03) — reimplementação nova,
 * sem copiar conteúdo bloqueado. Módulo puro: sem rede, sem banco, sem custo.
 *
 * B2-01: breakdown com conjunto fechado de categorias pré-semeadas — toda
 * categoria presente sempre, zero/sem-dados explícito, n e denominador em
 * cada entrada, reconciliação da soma, categoria desconhecida explícita e
 * veto quando candidato sem tipo some do breakdown.
 * B2-02: `distractorContamination` é número obrigatório em [0,1] — sem
 * nullable/optional/default e sem coerção; inválido reprova como
 * inconclusivo e inconclusivo nunca promove.
 * B2-03: schema único validado uma vez na borda — `method`/`datasetVersion`
 * string obrigatória não-vazia após trim, `codeSha` só SHA completo de
 * 40 hex ou ausência declarada (`null` explícito); original preservado,
 * normalização (trim/lowercase) só para comparação; inválido é rejeitado
 * nomeando o campo, nunca com TypeError.
export const RAG_CANDIDATE_CATEGORIES = [
  'relevant',
  'distractor',
  'irrelevant',
  'unknown',
] as const;
export type RagCandidateCategory = (typeof RAG_CANDIDATE_CATEGORIES)[number];
export interface RagBreakdownEntry {
  category: RagCandidateCategory;
  /** Candidatos contados nesta categoria (zero explícito, nunca omitido). */
  n: number;
  /** Total de candidatos da corrida — denominador de todas as entradas. */
  denominator: number;
  /** n/denominator; `null` explícito quando não há dados (denominador 0). */
  rate: number | null;
  noData: boolean;
export interface RagBreakdown {
  entries: RagBreakdownEntry[];
  totalCandidates: number;
  /** Soma dos n reconcilia com o total de candidatos recebidos. */
  reconciled: boolean;
  /** Candidatos sem tipo válido/desconhecidos: explícitos e vetam promoção. */
  veto: boolean;
  vetoReasons: string[];
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
function classifyCandidate(candidate: unknown): RagCandidateCategory {
  if (!isRecord(candidate)) return 'unknown';
  const category = candidate.category;
  if (typeof category !== 'string') return 'unknown';
  const normalized = category.trim().toLowerCase();
  return (RAG_CANDIDATE_CATEGORIES as readonly string[]).includes(normalized) &&
    normalized !== 'unknown'
    ? (normalized as RagCandidateCategory)
    : 'unknown';
/**
 * B2-01 — breakdown nunca omite categoria: sem candidatos, todas as
 * categorias aparecem com n=0, denominador=0, rate=null e noData=true.
 * Candidato sem tipo válido cai em `unknown` (explícito) e veta a corrida:
 * candidato sem breakdown/tipo não pode simplesmente sumir.
export function buildRagBreakdown(candidates: unknown): RagBreakdown {
  const list = Array.isArray(candidates) ? candidates : [];
  const counts = new Map<RagCandidateCategory, number>(
    RAG_CANDIDATE_CATEGORIES.map((category) => [category, 0]),
  for (const candidate of list) {
    const category = classifyCandidate(candidate);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const denominator = list.length;
  const entries: RagBreakdownEntry[] = RAG_CANDIDATE_CATEGORIES.map((category) => {
    const n = counts.get(category) ?? 0;
    return {
      category,
      n,
      denominator,
      rate: denominator === 0 ? null : n / denominator,
      noData: denominator === 0,
    };
  });
  const summed = entries.reduce((acc, entry) => acc + entry.n, 0);
  const unknownCount = counts.get('unknown') ?? 0;
  const vetoReasons: string[] = [];
  if (!Array.isArray(candidates)) vetoReasons.push('candidates ausente ou não é lista');
  if (unknownCount > 0) {
    vetoReasons.push(`${unknownCount} candidato(s) sem tipo válido (categoria unknown)`);
  }
  if (summed !== denominator) vetoReasons.push('soma do breakdown não reconcilia com o total');
    entries,
    totalCandidates: denominator,
    reconciled: summed === denominator,
    veto: vetoReasons.length > 0,
    vetoReasons,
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
 * Contaminação derivada do breakdown: sem candidatos o resultado é `null`
 * (sem evidência), nunca 0 coagido (B2-02).
export function computeDistractorContamination(breakdown: RagBreakdown): number | null {
  if (breakdown.totalCandidates === 0) return null;
  const distractor = breakdown.entries.find((entry) => entry.category === 'distractor');
  return distractor ? distractor.n / breakdown.totalCandidates : null;
export interface RagBaselineFieldError {
  field: string;
  message: string;
export interface RagBaselineRun {
  /** Valores originais, preservados como recebidos (B2-03). */
  method: string;
  datasetVersion: string;
  /** SHA completo de 40 hex, ou `null` = ausência declarada. */
  codeSha: string | null;
  /** Normalização só para comparação: trim + lowercase. */
  normalized: {
    method: string;
    datasetVersion: string;
    codeSha: string | null;
  };
  distractorContamination: number;
  breakdown: RagBreakdown;
  /** Inconclusivo (veto/sem dados) nunca promove. */
  canPromote: boolean;
export type RagBaselineParseResult =
  | { ok: true; inconclusive: false; value: RagBaselineRun }
  | { ok: false; inconclusive: true; canPromote: false; errors: RagBaselineFieldError[] };
const CODE_SHA_PATTERN = /^[0-9a-fA-F]{40}$/;
function parseRequiredLabel(
  input: Record<string, unknown>,
  field: 'method' | 'datasetVersion',
  errors: RagBaselineFieldError[],
): string | null {
  const value = input[field];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push({ field, message: `${field} é obrigatório e deve ser string não-vazia` });
    return null;
  return value;
 * Schema único da corrida de baseline, validado uma vez na borda.
 * Nenhum campo é coagido: string numérica, null, ausente, NaN ou fora de
 * faixa em `distractorContamination` reprova nomeando o campo (B2-02);
 * `method`/`datasetVersion`/`codeSha` inválidos idem (B2-03). Nunca lança.
export function parseRagBaselineRun(input: unknown): RagBaselineParseResult {
  const errors: RagBaselineFieldError[] = [];
  if (!isRecord(input)) {
      ok: false,
      inconclusive: true,
      canPromote: false,
      errors: [{ field: 'run', message: 'corrida de baseline deve ser um objeto' }],
  const method = parseRequiredLabel(input, 'method', errors);
  const datasetVersion = parseRequiredLabel(input, 'datasetVersion', errors);
  let codeSha: string | null = null;
  if (!('codeSha' in input)) {
    errors.push({
      field: 'codeSha',
      message: 'codeSha é obrigatório: SHA completo de 40 hex ou null (ausência declarada)',
    });
  } else if (input.codeSha === null) {
    codeSha = null;
  } else if (typeof input.codeSha === 'string' && CODE_SHA_PATTERN.test(input.codeSha.trim())) {
    codeSha = input.codeSha;
  } else {
    errors.push({
      field: 'codeSha',
      message: 'codeSha deve ser SHA completo de 40 hex ou null (ausência declarada)',
    });
  let distractorContamination: number | null = null;
  const rawContamination = input.distractorContamination;
  if (
    typeof rawContamination !== 'number' ||
    Number.isNaN(rawContamination) ||
    rawContamination < 0 ||
    rawContamination > 1
  ) {
    errors.push({
      field: 'distractorContamination',
      message: 'distractorContamination é obrigatório e deve ser número em [0,1], sem coerção',
    });
  } else {
    distractorContamination = rawContamination;
  if (
    method === null ||
    datasetVersion === null ||
    distractorContamination === null ||
    errors.length > 0
  ) {
    return { ok: false, inconclusive: true, canPromote: false, errors };
  const breakdown = buildRagBreakdown(input.candidates);
  return {
    ok: true,
    inconclusive: false,
    value: {
      method,
      datasetVersion,
      codeSha,
      normalized: {
        method: method.trim().toLowerCase(),
        datasetVersion: datasetVersion.trim().toLowerCase(),
        codeSha: codeSha === null ? null : codeSha.trim().toLowerCase(),
      },
      distractorContamination,
      breakdown,
      canPromote: !breakdown.veto && breakdown.totalCandidates > 0,
    },
  };
}

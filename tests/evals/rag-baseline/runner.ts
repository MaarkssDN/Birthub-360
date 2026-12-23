/**
 * Runner offline da linha de base RAG (79 Mina).
 *
 * Ingere o corpus sintético com o chunking real de conhecimento
 * (src/features/knowledge/chunking) e recupera por TF-IDF lexical local —
 * determinístico, R$ 0, sem rede e sem juiz. É a rodada de referência
 * reproduzível; a rodada com pgvector/embeddings e juiz local (Ragas)
 * entra como lote seguinte e deve bater/comparar contra estes números
 * declarando o método, nunca misturando as duas séries.
 */
import { chunkText } from '../../../src/features/knowledge/chunking';
import type {
  BaselineDataset,
  BaselineRun,
  QuestionRun,
  RetrievedContext,
} from './interfaces';
import { RAG_BASELINE_SCHEMA_VERSION } from './interfaces';
import { computeDeterministicMetrics } from './metrics';
import type { DeterministicMetrics } from './interfaces';

const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'para', 'por', 'com', 'sem', 'qual', 'quais', 'quantos', 'quantas',
  'posso', 'é', 'ao', 'à', 'os', 'as', 'se', 'que', 'como',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

interface IndexedChunk {
  documentId: string;
  chunkId: string;
  text: string;
  termFrequency: Map<string, number>;
}

export function indexCorpus(
  dataset: BaselineDataset,
  readDocument: (path: string) => string,
): { chunks: IndexedChunk[]; ingestionFailures: BaselineRun['ingestionFailures'] } {
  const chunks: IndexedChunk[] = [];
  const ingestionFailures: BaselineRun['ingestionFailures'] = [];
  for (const doc of dataset.documents) {
    try {
      const raw = readDocument(doc.path);
      const text = doc.format === 'html' ? raw.replace(/<[^>]+>/g, ' ') : raw;
      chunkText(text).forEach((chunk, index) => {
        const termFrequency = new Map<string, number>();
        for (const token of tokenize(chunk)) {
          termFrequency.set(token, (termFrequency.get(token) ?? 0) + 1);
        }
        chunks.push({
          documentId: doc.id,
          chunkId: `${doc.id}#${index}`,
          text: chunk,
          termFrequency,
        });
      });
    } catch (error) {
      ingestionFailures.push({
        documentId: doc.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { chunks, ingestionFailures };
}

export function retrieve(
  chunks: IndexedChunk[],
  question: string,
  limit = 8,
): RetrievedContext[] {
  const queryTokens = [...new Set(tokenize(question))];
  const documentFrequency = new Map<string, number>();
  for (const token of queryTokens) {
    documentFrequency.set(
      token,
      chunks.filter((c) => c.termFrequency.has(token)).length,
    );
  }
  return chunks
    .map((chunk) => {
      let score = 0;
      for (const token of queryTokens) {
        const tf = chunk.termFrequency.get(token) ?? 0;
        if (tf === 0) continue;
        const df = documentFrequency.get(token) ?? 0;
        score += tf * Math.log(1 + chunks.length / (1 + df));
      }
      return { documentId: chunk.documentId, chunkId: chunk.chunkId, score, text: chunk.text };
    })
    .filter((context) => (context.score ?? 0) > 0)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, limit);
}

export function runLexicalBaseline(
  dataset: BaselineDataset,
  readDocument: (path: string) => string,
  codeSha: string,
): { run: BaselineRun; metrics: DeterministicMetrics } {
  const { chunks, ingestionFailures } = indexCorpus(dataset, readDocument);
  const runs: QuestionRun[] = dataset.questions.map((question) => ({
    questionId: question.id,
    contexts: retrieve(chunks, question.question),
    // Sem gerador nesta rodada: resposta é o trecho recuperado de maior score,
    // declarado como tal. Geração com modelo local é o lote seguinte.
    answer: '',
  }));
  for (const run of runs) run.answer = run.contexts[0]?.text ?? 'Não consta no corpus sintético.';
  const run: BaselineRun = {
    schemaVersion: RAG_BASELINE_SCHEMA_VERSION,
    datasetVersion: dataset.datasetVersion,
    codeSha,
    generatorModel: 'lexical-tfidf-sem-gerador',
    runs,
    ingestionFailures,
  };
  return { run, metrics: computeDeterministicMetrics(dataset, run) };
 * Runner sintético do baseline RAG (item 4 das decisões de Marcelo,
 * 19/12/2026): baseline B2-01..03 mantida em `metrics.ts`; este runner só
 * executa dados sintéticos, antes de qualquer corpus real/pago (Mina/Ória).
 * Módulo puro: sem rede, sem banco, sem custo, sem dado real.
 * Barreira: `dataset.version` precisa começar com `synthetic-`; qualquer
 * outra versão (corpus real/golden/pago) é recusada nomeando o campo.
 * Resultado sintético nunca promove: `canPromote` é sempre `false` até
 * corpus real validado por Mina/Ória e G4/NYX no SHA exato.
import {
  buildRagBreakdown,
  computeDistractorContamination,
  parseRagBaselineRun,
  type RagBaselineFieldError,
  type RagBreakdown,
} from './metrics.js';
export interface SyntheticRagQuery {
  id: string;
  candidates: unknown[];
export interface SyntheticRagDataset {
  version: string;
  queries: SyntheticRagQuery[];
/** Dataset sintético determinístico embutido — nenhum dado real. */
export const SYNTHETIC_RAG_DATASET: SyntheticRagDataset = {
  version: 'synthetic-rag-v1',
  queries: [
    {
      id: 'synthetic-q1',
      candidates: [
        { category: 'relevant' },
        { category: 'relevant' },
        { category: 'distractor' },
        { category: 'irrelevant' },
      ],
    },
    {
      id: 'synthetic-q2',
      candidates: [{ category: 'relevant' }, { category: 'relevant' }, { category: 'relevant' }],
    },
    {
      id: 'synthetic-q3',
      candidates: [{ category: 'distractor' }, { category: 'irrelevant' }],
    },
  ],
};
export type SyntheticRagRunResult =
  | {
      ok: true;
      syntheticOnly: true;
      canPromote: false;
      promotionBlockedReason: string;
      method: string;
      datasetVersion: string;
      codeSha: string | null;
      queries: number;
      aggregate: RagBreakdown;
      /** Derivada do breakdown; `null` sem dados, nunca 0 coagido (B2-02). */
      distractorContamination: number | null;
  | { ok: false; syntheticOnly: true; canPromote: false; errors: RagBaselineFieldError[] };
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
export function runSyntheticRagBaseline(input: unknown): SyntheticRagRunResult {
  const errors: RagBaselineFieldError[] = [];
  if (!isRecord(input)) {
    return {
      ok: false,
      syntheticOnly: true,
      canPromote: false,
      errors: [{ field: 'run', message: 'corrida sintética deve ser um objeto' }],
    };
  const dataset = isRecord(input.dataset) ? input.dataset : null;
  const version = dataset?.version;
  if (typeof version !== 'string' || !version.trim().toLowerCase().startsWith('synthetic-')) {
    errors.push({
      field: 'datasetVersion',
      message:
        'runner só aceita dataset sintético (version synthetic-*); corpus real/pago exige Mina/Ória',
    });
  const queries = dataset && Array.isArray(dataset.queries) ? dataset.queries : null;
  if (!queries) {
    errors.push({ field: 'queries', message: 'dataset sintético deve ter queries (lista)' });
  if (errors.length > 0 || !queries || typeof version !== 'string') {
    return { ok: false, syntheticOnly: true, canPromote: false, errors };
  const allCandidates: unknown[] = [];
  for (const query of queries) {
    if (isRecord(query) && Array.isArray(query.candidates)) {
      allCandidates.push(...query.candidates);
    } else {
      allCandidates.push(query);
  const aggregate = buildRagBreakdown(allCandidates);
  const contamination = computeDistractorContamination(aggregate);
  // Valida method/codeSha pelo schema único do baseline (B2-03); a
  // contaminação informada é a derivada, ou 0 apenas para validação de
  // borda quando não há dados — o resultado expõe `null` nesse caso.
  const parsed = parseRagBaselineRun({
    method: input.method,
    datasetVersion: version,
    codeSha: input.codeSha,
    distractorContamination: contamination ?? 0,
    candidates: allCandidates,
  });
  if (!parsed.ok) {
    return { ok: false, syntheticOnly: true, canPromote: false, errors: parsed.errors };
  return {
    ok: true,
    syntheticOnly: true,
    canPromote: false,
    promotionBlockedReason:
      'resultado só sintético: promoção exige corpus real validado por Mina/Ória e G4/NYX no SHA exato',
    method: parsed.value.method,
    datasetVersion: version,
    codeSha: parsed.value.codeSha,
    queries: queries.length,
    aggregate,
    distractorContamination: contamination,
}

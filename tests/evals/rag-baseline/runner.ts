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
}

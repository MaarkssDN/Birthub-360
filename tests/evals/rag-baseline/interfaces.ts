/**
 * Interfaces versionadas da linha de base RAG (Agente 79 Mina).
 *
 * Contrato estável entre: corpus sintético, dataset de perguntas com
 * gabarito, runner de rodada e relatório de métricas. Mudança incompatível
 * exige bump de RAG_BASELINE_SCHEMA_VERSION e changelog no README — gabarito
 * ou schema mudado invalida comparação com rodadas anteriores.
 *
 * Somente dados sintéticos. Nenhum documento de tenant entra aqui.
 */

export const RAG_BASELINE_SCHEMA_VERSION = '1.0.0' as const;
export const RAG_BASELINE_DATASET_VERSION = '2026-12-13.2' as const;

export type CorpusFormat = 'md' | 'txt' | 'csv' | 'json' | 'html' | 'pdf' | 'docx';

export interface CorpusDocument {
  /** Id estável do documento sintético (ex.: 'doc-politica-devolucao'). */
  id: string;
  /** Caminho relativo dentro de tests/evals/rag-baseline/corpus/. */
  path: string;
  format: CorpusFormat;
  /** Título sintético, marcado como fictício. */
  title: string;
  /** true quando o documento é distrator semântico de outro. */
  distractor?: boolean;
}

export type QuestionKind = 'fato-direto' | 'tabela' | 'sintese' | 'sem-resposta';

export interface BaselineQuestion {
  id: string;
  kind: QuestionKind;
  question: string;
  /** Resposta esperada; para 'sem-resposta', a resposta correta é não constar. */
  expectedAnswer: string;
  /** Documentos-fonte do gabarito (vazio em 'sem-resposta'). */
  expectedDocumentIds: string[];
  /** Trechos literais que sustentam a resposta (vazio em 'sem-resposta'). */
  expectedSnippets: string[];
}

export interface BaselineDataset {
  schemaVersion: typeof RAG_BASELINE_SCHEMA_VERSION;
  datasetVersion: string;
  synthetic: true;
  documents: CorpusDocument[];
  questions: BaselineQuestion[];
}

export interface RetrievedContext {
  documentId: string;
  chunkId?: string;
  score?: number;
  text: string;
}

export interface QuestionRun {
  questionId: string;
  contexts: RetrievedContext[];
  answer: string;
  latencyMs?: number;
}

export interface BaselineRun {
  schemaVersion: typeof RAG_BASELINE_SCHEMA_VERSION;
  datasetVersion: string;
  /** SHA do código medido na rodada. */
  codeSha: string;
  /** Modelo gerador local usado (ex.: ollama/...); nunca API paga. */
  generatorModel: string;
  /** Juiz local, quando houver; métricas de juiz são report-only. */
  judgeModel?: string;
  runs: QuestionRun[];
  ingestionFailures: Array<{ documentId: string; error: string }>;
}

export interface DeterministicMetrics {
  questions: number;
  hitAt1: number;
  hitAt4: number;
  hitAt8: number;
  recallAt8: number;
  mrr: number;
  contextPrecision: number;
  ingestionFailureRate: number;
}

export function validateDataset(dataset: BaselineDataset): string[] {
  const errors: string[] = [];
  if (dataset.schemaVersion !== RAG_BASELINE_SCHEMA_VERSION) {
    errors.push(`schemaVersion inesperada: ${dataset.schemaVersion}`);
  }
  if (dataset.synthetic !== true) errors.push('dataset deve declarar synthetic: true');
  const docIds = new Set(dataset.documents.map((d) => d.id));
  if (docIds.size !== dataset.documents.length) errors.push('ids de documento duplicados');
  const questionIds = new Set(dataset.questions.map((q) => q.id));
  if (questionIds.size !== dataset.questions.length) errors.push('ids de pergunta duplicados');
  for (const q of dataset.questions) {
    for (const id of q.expectedDocumentIds) {
      if (!docIds.has(id)) errors.push(`${q.id}: documento-gabarito inexistente ${id}`);
    }
    if (q.kind === 'sem-resposta' && q.expectedDocumentIds.length > 0) {
      errors.push(`${q.id}: sem-resposta não pode ter documento-gabarito`);
    }
    if (q.kind !== 'sem-resposta' && q.expectedDocumentIds.length === 0) {
      errors.push(`${q.id}: pergunta com resposta exige documento-gabarito`);
    }
  }
  return errors;
}

/**
 * Limiares de aceite declarados ANTES de comparar candidatos (ressalva R2
 * do G4 do Silas): candidato (ex.: Docling, pgvector) só é considerado
 * melhor se não regredir nenhum limiar e melhorar ao menos um, na mesma
 * versão de dataset e declarando o método. Mudar limiar depois de ver o
 * resultado invalida a comparação.
 */
export const BASELINE_ACCEPTANCE = {
  minHitAt4: 0.9,
  minRecallAt8: 0.9,
  minMrr: 0.8,
  minContextPrecision: 0.4,
  maxIngestionFailureRate: 0,
  maxDistractorContamination: 0.3,
} as const;

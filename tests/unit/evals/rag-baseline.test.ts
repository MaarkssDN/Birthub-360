import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  validateDataset,
  type BaselineDataset,
  type BaselineRun,
} from '../../evals/rag-baseline/interfaces';
import {
  computeDeterministicMetrics,
  hitAtK,
  reciprocalRank,
} from '../../evals/rag-baseline/metrics';
import { runLexicalBaseline } from '../../evals/rag-baseline/runner';

const dataset = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/evals/rag-baseline/dataset.json'), 'utf8'),
) as BaselineDataset;

describe('rag-baseline dataset sintético', () => {
  it('dataset versionado é válido e 100% sintético', () => {
    expect(validateDataset(dataset)).toEqual([]);
    expect(dataset.synthetic).toBe(true);
    expect(dataset.questions.some((q) => q.kind === 'sem-resposta')).toBe(true);
    expect(dataset.documents.some((d) => d.distractor)).toBe(true);
  });

  it('trechos-gabarito existem literalmente no corpus', () => {
    for (const question of dataset.questions) {
      for (const snippet of question.expectedSnippets) {
        const found = dataset.documents
          .filter((d) => question.expectedDocumentIds.includes(d.id))
          .some((d) =>
            readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', d.path), 'utf8')
              .includes(snippet),
          );
        expect(found, `${question.id}: ${snippet}`).toBe(true);
      }
    }
  });
});

describe('rag-baseline métricas determinísticas', () => {
  const run: BaselineRun = {
    schemaVersion: '1.0.0',
    datasetVersion: dataset.datasetVersion,
    codeSha: 'sintetico',
    generatorModel: 'echo',
    ingestionFailures: [],
    runs: [
      {
        questionId: 'q01-devolucao-prazo',
        answer: '15 dias',
        contexts: [
          { documentId: 'doc-politica-devolucao-distrator', text: 'distrator' },
          { documentId: 'doc-politica-devolucao', text: 'gabarito' },
        ],
      },
      {
        questionId: 'q05-sintese-devolucao-seguro',
        answer: '15 dias, 2%',
        contexts: [
          { documentId: 'doc-politica-devolucao', text: 'a' },
          { documentId: 'doc-seguro-carga', text: 'b' },
        ],
      },
    ],
  };

  it('hit@k e MRR refletem a posição do gabarito', () => {
    expect(hitAtK(dataset, run.runs[0], 1)).toBe(0);
    expect(hitAtK(dataset, run.runs[0], 4)).toBe(1);
    expect(reciprocalRank(dataset, run.runs[0])).toBe(0.5);
  });

  it('agregado é reproduzível', () => {
    const metrics = computeDeterministicMetrics(dataset, run);
    expect(metrics.questions).toBe(2);
    expect(metrics.hitAt8).toBe(1);
    expect(metrics.recallAt8).toBe(1);
    expect(metrics.mrr).toBe(0.75);
    expect(metrics.ingestionFailureRate).toBe(0);
  });
});


describe('rag-baseline runner lexical (rodada de referência)', () => {
  it('executa a rodada sintética e produz métricas reproduzíveis', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const first = runLexicalBaseline(dataset, read, 'teste');
    const second = runLexicalBaseline(dataset, read, 'teste');
    expect(first.metrics).toEqual(second.metrics);
    expect(first.run.ingestionFailures).toEqual([]);
    expect(first.metrics.questions).toBe(10);
    expect(first.metrics.hitAt8).toBeGreaterThan(0);
  });
});

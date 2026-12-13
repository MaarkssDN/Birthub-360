import { BASELINE_ACCEPTANCE } from './interfaces';
import type { BaselineDataset, BaselineRun } from './interfaces';
import {
  abstentionCorrect,
  computeDeterministicMetrics,
  evaluateAcceptance,
  snippetGrounding,
} from './metrics';

/**
 * Relatório serializável de uma rodada da linha de base — o artefato que o
 * job CI report-only publica e que candidatos (Docling, pgvector) devem
 * produzir no mesmo formato para comparação justa, declarando o método.
 */
export interface BaselineReport {
  schemaVersion: '1.0.0';
  datasetVersion: string;
  method: string;
  codeSha: string;
  metrics: ReturnType<typeof computeDeterministicMetrics>;
  groundingMean: number;
  abstention: { total: number; correct: number };
  acceptance: ReturnType<typeof evaluateAcceptance>;
  caveat: string;
}

export function buildBaselineReport(
  dataset: BaselineDataset,
  run: BaselineRun,
): BaselineReport {
  const metrics = computeDeterministicMetrics(dataset, run);
  const scored = run.runs.filter(
    (r) => dataset.questions.find((q) => q.id === r.questionId)?.kind !== 'sem-resposta',
  );
  const noAnswer = run.runs.filter(
    (r) => dataset.questions.find((q) => q.id === r.questionId)?.kind === 'sem-resposta',
  );
  const groundingMean =
    scored.length === 0
      ? 0
      : scored.reduce((sum, r) => sum + snippetGrounding(dataset, r), 0) / scored.length;
  return {
    schemaVersion: '1.0.0',
    datasetVersion: dataset.datasetVersion,
    method: run.generatorModel,
    codeSha: run.codeSha,
    metrics,
    groundingMean,
    abstention: {
      total: noAnswer.length,
      correct: noAnswer.filter((r) => abstentionCorrect(r)).length,
    },
    acceptance: evaluateAcceptance(metrics, BASELINE_ACCEPTANCE),
    caveat:
      'Corpus sintético pequeno mede regressão e encanamento, não qualidade de produção; comparar só mesma versão de dataset declarando o método.',
  };
}

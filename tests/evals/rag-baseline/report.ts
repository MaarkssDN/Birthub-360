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

export interface ReportComparison {
  comparable: boolean;
  reason?: string;
  deltas: Record<string, number>;
  regressions: string[];
  improvements: string[];
  /** Melhor = comparável, sem regressão e ao menos uma melhora (regra R2). */
  candidateBetter: boolean;
}

const HIGHER_IS_BETTER = ['hitAt1', 'hitAt4', 'hitAt8', 'recallAt8', 'mrr', 'contextPrecision'] as const;

/**
 * Compara candidato × linha de base. Versões de dataset diferentes não são
 * comparáveis — comparar assim mesmo é como o ganho vira maquiagem.
 */
export function compareReports(
  baseline: BaselineReport,
  candidate: BaselineReport,
): ReportComparison {
  if (baseline.datasetVersion !== candidate.datasetVersion) {
    return {
      comparable: false,
      reason: `dataset ${baseline.datasetVersion} ≠ ${candidate.datasetVersion}`,
      deltas: {},
      regressions: [],
      improvements: [],
      candidateBetter: false,
    };
  }
  const deltas: Record<string, number> = {};
  const regressions: string[] = [];
  const improvements: string[] = [];
  for (const key of HIGHER_IS_BETTER) {
    const delta = candidate.metrics[key] - baseline.metrics[key];
    deltas[key] = delta;
    if (delta < 0) regressions.push(key);
    if (delta > 0) improvements.push(key);
  }
  const failureDelta =
    candidate.metrics.ingestionFailureRate - baseline.metrics.ingestionFailureRate;
  deltas.ingestionFailureRate = failureDelta;
  if (failureDelta > 0) regressions.push('ingestionFailureRate');
  if (failureDelta < 0) improvements.push('ingestionFailureRate');
  const groundingDelta = candidate.groundingMean - baseline.groundingMean;
  deltas.groundingMean = groundingDelta;
  if (groundingDelta < 0) regressions.push('groundingMean');
  if (groundingDelta > 0) improvements.push('groundingMean');
  return {
    comparable: true,
    deltas,
    regressions,
    improvements,
    candidateBetter: regressions.length === 0 && improvements.length > 0,
  };
}

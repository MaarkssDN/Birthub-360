import { BASELINE_ACCEPTANCE } from './interfaces';
import type { BaselineDataset, BaselineRun } from './interfaces';
import {
  abstentionCorrect,
  breakdownByKind,
  distractorContamination,
  computeDeterministicMetrics,
  evaluateAcceptance,
  evaluateContamination,
  snippetGrounding,
} from './metrics';
import type { KindBreakdown } from './metrics';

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
  breakdown: KindBreakdown[];
  distractorContamination: number;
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
  const contamination = distractorContamination(dataset, run);
  const baseAcceptance = evaluateAcceptance(metrics, BASELINE_ACCEPTANCE);
  const contaminationVerdict = evaluateContamination(
    contamination,
    BASELINE_ACCEPTANCE.maxDistractorContamination,
  );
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
    acceptance: {
      passed: baseAcceptance.passed && contaminationVerdict.passed,
      failures: [...baseAcceptance.failures, ...contaminationVerdict.failures],
    },
    breakdown: breakdownByKind(dataset, run),
    distractorContamination: contamination,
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

/** String não-vazia de verdade: valor não-string (number/objeto truthy) não chama .trim. */
const isNonBlankString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/** Faixa [0,1] só para number finito: null/string/boolean não passam por coerção. */
const isUnitInterval = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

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
  if (baseline.method !== candidate.method) {
    return {
      comparable: false,
      reason: `séries distintas: ${baseline.method} × ${candidate.method}`,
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
  // Contaminação é menor-é-melhor; relatório antigo sem o campo não
  // inventa delta — só compara quando os dois lados mediram.
  if (
    baseline.distractorContamination !== undefined &&
    candidate.distractorContamination !== undefined
  ) {
    const contaminationDelta =
      candidate.distractorContamination - baseline.distractorContamination;
    deltas.distractorContamination = contaminationDelta;
    if (contaminationDelta > 0) regressions.push('distractorContamination');
    if (contaminationDelta < 0) improvements.push('distractorContamination');
  }
  // Candidato que omite a quebra inteira (undefined) quando o baseline a tem não
  // é neutro: comparação por tipo impossível = cobertura perdida, veta.
  if (baseline.breakdown && !candidate.breakdown) {
    regressions.push('breakdown.missing');
  }
  // Quebra por tipo: tipo que piora veta 'melhor' mesmo com média subindo.
  if (baseline.breakdown && candidate.breakdown) {
    for (const baseEntry of baseline.breakdown) {
      const candEntry = candidate.breakdown.find((b) => b.kind === baseEntry.kind);
      // Tipo que some do candidato não é neutro: cobertura perdida veta.
      if (!candEntry) {
        regressions.push(`breakdown.${baseEntry.kind}.missing`);
        continue;
      }
      // Menos perguntas do tipo = cobertura encolhida, não ganho.
      if (candEntry.questions < baseEntry.questions) {
        regressions.push(`breakdown.${baseEntry.kind}.questions`);
      }
      const hitDelta = candEntry.hitAt4 - baseEntry.hitAt4;
      deltas[`breakdown.${baseEntry.kind}.hitAt4`] = hitDelta;
      if (hitDelta < 0) regressions.push(`breakdown.${baseEntry.kind}.hitAt4`);
      if (hitDelta > 0) improvements.push(`breakdown.${baseEntry.kind}.hitAt4`);
      const groundingKindDelta = candEntry.groundingMean - baseEntry.groundingMean;
      deltas[`breakdown.${baseEntry.kind}.groundingMean`] = groundingKindDelta;
      if (groundingKindDelta < 0) regressions.push(`breakdown.${baseEntry.kind}.groundingMean`);
      if (groundingKindDelta > 0) improvements.push(`breakdown.${baseEntry.kind}.groundingMean`);
    }
  }
  // Abstenção: responder sem fonte é regressão, mesmo com métrica subindo.
  if (baseline.abstention && candidate.abstention && baseline.abstention.total > 0 && candidate.abstention.total > 0) {
    const baseRate = baseline.abstention.correct / baseline.abstention.total;
    const candRate = candidate.abstention.correct / candidate.abstention.total;
    const abstentionDelta = candRate - baseRate;
    deltas.abstentionRate = abstentionDelta;
    if (abstentionDelta < 0) regressions.push('abstentionRate');
    if (abstentionDelta > 0) improvements.push('abstentionRate');
    // Total de sem-resposta encolhendo é cobertura perdida, não ganho.
    if (candidate.abstention.total < baseline.abstention.total) {
      regressions.push('abstentionTotal');
    }
  }
  const groundingDelta = candidate.groundingMean - baseline.groundingMean;
  deltas.groundingMean = groundingDelta;
  if (groundingDelta < 0) regressions.push('groundingMean');
  if (groundingDelta > 0) improvements.push('groundingMean');
  // Delta não-finito (NaN/Infinity) não é neutro: número quebrado veta.
  for (const [key, delta] of Object.entries(deltas)) {
    if (!Number.isFinite(delta) && !regressions.includes(key)) regressions.push(key);
  }
  return {
    comparable: true,
    deltas,
    regressions,
    improvements,
    candidateBetter: regressions.length === 0 && improvements.length > 0,
  };
}

export interface ReportValidation {
  valid: boolean;
  errors: string[];
}

/**
 * Valida um relatório vindo de fora (artefato de CI, candidato) antes de
 * comparar: métrica fora de [0,1], schema errado ou aceite inconsistente
 * com as métricas reprova — relatório adulterado não vira "melhora".
 */
export function validateBaselineReport(value: unknown): ReportValidation {
  const errors: string[] = [];
  if (typeof value !== 'object' || value === null) {
    return { valid: false, errors: ['relatório não é objeto'] };
  }
  const report = value as Partial<BaselineReport>;
  if (report.schemaVersion !== '1.0.0') errors.push('schemaVersion ≠ 1.0.0');
  if (!isNonBlankString(report.datasetVersion)) errors.push('datasetVersion ausente');
  if (!isNonBlankString(report.method)) errors.push('method ausente (método deve ser declarado)');
  if (!isNonBlankString(report.codeSha)) errors.push('codeSha ausente');
  // Número sem ressalva vira alegação de qualidade: caveat é obrigatório.
  if (!isNonBlankString(report.caveat)) errors.push('caveat ausente (ressalva de corpus)');
  const metrics = report.metrics;
  if (typeof metrics !== 'object' || metrics === null || Array.isArray(metrics)) {
    errors.push('metrics ausente');
    return { valid: false, errors };
  }
  for (const key of [...HIGHER_IS_BETTER, 'ingestionFailureRate'] as const) {
    const metric = metrics[key];
    if (typeof metric !== 'number' || !(metric >= 0 && metric <= 1)) {
      errors.push(`${key} fora de [0,1]: ${String(metric)}`);
    }
  }
  if (typeof report.groundingMean !== 'number' || !(report.groundingMean >= 0 && report.groundingMean <= 1)) {
    errors.push('groundingMean fora de [0,1]');
  }
  if (!isUnitInterval(report.distractorContamination)) {
    errors.push('distractorContamination fora de [0,1]');
  }
  if (
    typeof report.abstention !== 'object' ||
    report.abstention === null ||
    Array.isArray(report.abstention) ||
    !Number.isInteger(report.abstention.total) ||
    !Number.isInteger(report.abstention.correct) ||
    report.abstention.total < 0 ||
    report.abstention.correct < 0 ||
    report.abstention.correct > report.abstention.total
  ) {
    errors.push('abstention inválida');
  }
  if (report.breakdown === undefined) errors.push('breakdown ausente');
  if (report.breakdown !== undefined) {
    if (!Array.isArray(report.breakdown) || report.breakdown.length === 0) {
      errors.push('breakdown não é lista não-vazia');
    } else {
      const kinds = new Set(['fato-direto', 'tabela', 'sintese', 'sem-resposta']);
      const seen = new Set<string>();
      for (const entry of report.breakdown) {
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
          errors.push('breakdown item inválido');
          continue;
        }
        if (!kinds.has(entry.kind)) errors.push(`breakdown kind desconhecido ${entry.kind}`);
        if (seen.has(entry.kind)) errors.push(`breakdown kind duplicado ${entry.kind}`);
        seen.add(entry.kind);
        if (!Number.isInteger(entry.questions) || entry.questions < 0) {
          errors.push(`breakdown ${entry.kind} questions inválido`);
        }
        if (!isUnitInterval(entry.hitAt4) || !isUnitInterval(entry.groundingMean)) {
          errors.push(`breakdown ${entry.kind} fora de [0,1]`);
        }
      }
    }
  }
  if (
    typeof report.acceptance !== 'object' ||
    report.acceptance === null ||
    Array.isArray(report.acceptance) ||
    typeof report.acceptance.passed !== 'boolean' ||
    !Array.isArray(report.acceptance.failures) ||
    report.acceptance.failures.some((f) => typeof f !== 'string')
  ) {
    errors.push('acceptance malformado');
  }
  if (errors.length === 0 && report.acceptance) {
    const recomputedBase = evaluateAcceptance(metrics, BASELINE_ACCEPTANCE);
    const recomputedContamination =
      report.distractorContamination === undefined
        ? { passed: true }
        : evaluateContamination(
            report.distractorContamination,
            BASELINE_ACCEPTANCE.maxDistractorContamination,
          );
    if ((recomputedBase.passed && recomputedContamination.passed) !== report.acceptance.passed) {
      errors.push('acceptance inconsistente com as métricas declaradas');
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Resumo Markdown do relatório p/ sumário do job CI report-only.
 * A ressalva de corpus vai sempre junto — número sem ressalva vira
 * alegação de qualidade que o corpus pequeno não sustenta.
 */
export function renderReportMarkdown(report: BaselineReport): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const lines = [
    `## Linha de base RAG — dataset ${report.datasetVersion}`,
    '',
    `- Método: ${report.method} · SHA: ${report.codeSha}`,
    `- Hit@4 ${pct(report.metrics.hitAt4)} · Recall@8 ${pct(report.metrics.recallAt8)} · MRR ${report.metrics.mrr.toFixed(3)} · precisão de contexto ${pct(report.metrics.contextPrecision)}`,
    `- Fundamentação média ${pct(report.groundingMean)} · abstenção ${report.abstention.correct}/${report.abstention.total} · falha de ingestão ${pct(report.metrics.ingestionFailureRate)} · contaminação por distrator ${pct(report.distractorContamination ?? 0)}`,
    `- Aceite: ${report.acceptance.passed ? 'PASSOU' : `REPROVOU (${report.acceptance.failures.join('; ')})`}`,
  ];
  if (report.breakdown?.length) {
    lines.push('', '| Tipo | Perguntas | Hit@4 | Fundamentação |', '| --- | --- | --- | --- |');
    for (const entry of report.breakdown) {
      lines.push(`| ${entry.kind} | ${entry.questions} | ${pct(entry.hitAt4)} | ${pct(entry.groundingMean)} |`);
    }
  }
  lines.push('', `> ${report.caveat}`);
  return lines.join('\n');
}

/** Resumo Markdown da comparação p/ sumário do CI, com vetos nomeados. */
export function renderComparisonMarkdown(comparison: ReportComparison): string {
  if (!comparison.comparable) {
    return `## Comparação RAG\n\nNão comparável: ${comparison.reason ?? 'motivo não declarado'}`;
  }
  const lines = [
    '## Comparação RAG',
    '',
    `- Veredito: ${comparison.candidateBetter ? 'candidato melhor' : 'sem ganho comprovado'}`,
  ];
  if (comparison.reason) lines.push(`- ${comparison.reason}`);
  if (comparison.improvements.length) {
    lines.push(`- Melhoras: ${comparison.improvements.join(', ')}`);
  }
  if (comparison.regressions.length) {
    lines.push(`- Regressões (vetam): ${comparison.regressions.join(', ')}`);
  }
  return lines.join('\n');
}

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

import { BASELINE_ACCEPTANCE } from '../../evals/rag-baseline/interfaces';
import {
  abstentionCorrect,
  evaluateAcceptance,
  snippetGrounding,
} from '../../evals/rag-baseline/metrics';

describe('rag-baseline fundamentação, abstenção e aceite', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');

  it('trechos-gabarito estão fundamentados nos contextos da rodada lexical', () => {
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const scored = run.runs.filter(
      (r) => dataset.questions.find((q) => q.id === r.questionId)?.kind !== 'sem-resposta',
    );
    for (const questionRun of scored) {
      expect(snippetGrounding(dataset, questionRun), questionRun.questionId).toBe(1);
    }
  });

  it('pergunta sem resposta não inventa fundamentação', () => {
    expect(abstentionCorrect({ questionId: 'q07', contexts: [], answer: 'Não consta no corpus sintético.' })).toBe(true);
    expect(abstentionCorrect({ questionId: 'q07', contexts: [], answer: 'O salário é 10000 reais.' })).toBe(false);
  });

  it('rodada lexical passa nos limiares declarados e regressão reprova', () => {
    const { metrics } = runLexicalBaseline(dataset, read, 'teste');
    expect(evaluateAcceptance(metrics, BASELINE_ACCEPTANCE)).toEqual({ passed: true, failures: [] });
    const regressed = { ...metrics, mrr: 0.5, ingestionFailureRate: 0.2 };
    const verdict = evaluateAcceptance(regressed, BASELINE_ACCEPTANCE);
    expect(verdict.passed).toBe(false);
    expect(verdict.failures).toHaveLength(2);
  });
});

import { buildBaselineReport } from '../../evals/rag-baseline/report';

describe('rag-baseline relatório serializável', () => {
  it('relatório da rodada lexical é JSON estável com aceite e ressalva', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    const roundTripped = JSON.parse(JSON.stringify(report)) as typeof report;
    expect(roundTripped.datasetVersion).toBe(dataset.datasetVersion);
    expect(roundTripped.acceptance.passed).toBe(true);
    expect(roundTripped.groundingMean).toBe(1);
    expect(roundTripped.abstention.total).toBe(2);
    expect(roundTripped.caveat).toContain('não qualidade de produção');
  });
});

import { compareReports } from '../../evals/rag-baseline/report';

describe('rag-baseline comparação candidato × base', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
  const { run } = runLexicalBaseline(dataset, read, 'teste');
  const baseline = buildBaselineReport(dataset, run);

  it('mesmo relatório: comparável, sem melhora nem regressão', () => {
    const cmp = compareReports(baseline, baseline);
    expect(cmp.comparable).toBe(true);
    expect(cmp.candidateBetter).toBe(false);
    expect(cmp.regressions).toEqual([]);
  });

  it('dataset diferente não é comparável', () => {
    const other = { ...baseline, datasetVersion: '1999-01-01.0' };
    expect(compareReports(baseline, other).comparable).toBe(false);
  });

  it('regressão em qualquer métrica veta "melhor", mesmo com melhora', () => {
    const candidate = {
      ...baseline,
      metrics: { ...baseline.metrics, contextPrecision: 0.99, mrr: 0.5 },
    };
    const cmp = compareReports(baseline, candidate);
    expect(cmp.improvements).toContain('contextPrecision');
    expect(cmp.regressions).toContain('mrr');
    expect(cmp.candidateBetter).toBe(false);
  });
});

import { validateBaselineReport } from '../../evals/rag-baseline/report';

describe('rag-baseline validação de relatório externo', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
  const { run } = runLexicalBaseline(dataset, read, 'teste');
  const report = buildBaselineReport(dataset, run);

  it('relatório íntegro valida', () => {
    expect(validateBaselineReport(JSON.parse(JSON.stringify(report)))).toEqual({
      valid: true,
      errors: [],
    });
  });

  it('métrica impossível e aceite adulterado reprovam', () => {
    const impossible = { ...report, metrics: { ...report.metrics, mrr: 1.5 } };
    expect(validateBaselineReport(impossible).valid).toBe(false);
    const forged = {
      ...report,
      metrics: { ...report.metrics, mrr: 0.1 },
      acceptance: { passed: true, failures: [] },
    };
    const verdict = validateBaselineReport(forged);
    expect(verdict.valid).toBe(false);
    expect(verdict.errors.join(' ')).toContain('inconsistente');
  });
});

import { breakdownByKind } from '../../evals/rag-baseline/metrics';

describe('rag-baseline quebra por tipo de pergunta', () => {
  it('cada tipo aparece com contagem e Hit@4 próprios', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const breakdown = breakdownByKind(dataset, run);
    const byKind = Object.fromEntries(breakdown.map((b) => [b.kind, b]));
    expect(byKind['fato-direto'].questions).toBeGreaterThan(0);
    expect(byKind['sem-resposta'].questions).toBe(2);
    for (const entry of breakdown) {
      if (entry.kind !== 'sem-resposta') expect(entry.hitAt4, entry.kind).toBe(1);
    }
  });
});

describe('rag-baseline relatório com quebra por tipo', () => {
  it('relatório carrega breakdown e validação o confere', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(report.breakdown.length).toBeGreaterThan(2);
    expect(validateBaselineReport(report).valid).toBe(true);
    const forged = {
      ...report,
      breakdown: report.breakdown.map((b) => ({ ...b, hitAt4: 2 })),
    };
    expect(validateBaselineReport(forged).valid).toBe(false);
  });
});

import { renderComparisonMarkdown, renderReportMarkdown } from '../../evals/rag-baseline/report';

describe('rag-baseline resumo Markdown', () => {
  it('sumário carrega método, aceite, quebra e ressalva', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const md = renderReportMarkdown(buildBaselineReport(dataset, run));
    expect(md).toContain(dataset.datasetVersion);
    expect(md).toContain('Aceite: PASSOU');
    expect(md).toContain('| fato-direto |');
    expect(md).toContain('não qualidade de produção');
  });
});

import { distractorContamination } from '../../evals/rag-baseline/metrics';

describe('rag-baseline contaminação por distrator', () => {
  it('rodada lexical tem contaminação medida e menor que 1', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const contamination = distractorContamination(dataset, run);
    expect(contamination).toBeGreaterThanOrEqual(0);
    expect(contamination).toBeLessThan(0.5);
    const clean = { ...run, runs: run.runs.map((r) => ({ ...r, contexts: [] })) };
    expect(distractorContamination(dataset, clean)).toBe(0);
  });
});

describe('rag-baseline contaminação no relatório', () => {
  it('relatório carrega a contaminação e a validação a confere', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(report.distractorContamination).toBe(distractorContamination(dataset, run));
    expect(renderReportMarkdown(report)).toContain('contaminação por distrator');
    expect(validateBaselineReport({ ...report, distractorContamination: 2 }).valid).toBe(false);
  });
});

describe('rag-baseline comparação com contaminação', () => {
  it('mais contaminação veta melhor, mesmo com métrica subindo', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const worse = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      distractorContamination: base.distractorContamination + 0.1,
    };
    const cmp = compareReports(base, worse);
    expect(cmp.regressions).toContain('distractorContamination');
    expect(cmp.candidateBetter).toBe(false);
  });
});

import { evaluateContamination } from '../../evals/rag-baseline/metrics';

describe('rag-baseline teto de contaminação', () => {
  it('rodada lexical passa no teto declarado; acima reprova nomeando', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const contamination = distractorContamination(dataset, run);
    expect(evaluateContamination(contamination, BASELINE_ACCEPTANCE.maxDistractorContamination).passed).toBe(true);
    const over = evaluateContamination(0.9, BASELINE_ACCEPTANCE.maxDistractorContamination);
    expect(over.passed).toBe(false);
    expect(over.failures[0]).toContain('distractorContamination');
  });
});

describe('rag-baseline aceite com contaminação no relatório', () => {
  it('relatório lexical segue aprovado e forjado acima do teto é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(report.acceptance.passed).toBe(true);
    const forged = { ...report, distractorContamination: 0.9 };
    expect(validateBaselineReport(forged).valid).toBe(false);
  });
});

describe('rag-baseline validação da quebra', () => {
  it('rejeita NaN, kind desconhecido/duplicado e contagem inválida', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    const nan = { ...report, breakdown: report.breakdown.map((b, i) => (i === 0 ? { ...b, hitAt4: Number.NaN } : b)) };
    expect(validateBaselineReport(nan).valid).toBe(false);
    const dup = { ...report, breakdown: [...report.breakdown, report.breakdown[0]] };
    expect(validateBaselineReport(dup).valid).toBe(false);
    const bad = { ...report, breakdown: report.breakdown.map((b, i) => (i === 0 ? { ...b, questions: -1 } : b)) };
    expect(validateBaselineReport(bad).valid).toBe(false);
  });
});

describe('rag-baseline validação NaN', () => {
  it('rejeita NaN em métrica/fundamentação e abstenção impossível', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(validateBaselineReport({ ...report, metrics: { ...report.metrics, hitAt4: Number.NaN } }).valid).toBe(false);
    expect(validateBaselineReport({ ...report, groundingMean: Number.NaN }).valid).toBe(false);
    expect(validateBaselineReport({ ...report, abstention: { total: 1, correct: 2 } }).valid).toBe(false);
  });
});

describe('rag-baseline comparação por tipo', () => {
  it('tipo que piora veta melhor mesmo com média subindo', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const worse = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      breakdown: base.breakdown.map((b, i) => (i === 0 ? { ...b, hitAt4: b.hitAt4 - 0.5 } : b)),
    };
    const cmp = compareReports(base, worse);
    expect(cmp.regressions.some((r) => r.startsWith('breakdown.'))).toBe(true);
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline fundamentação por tipo', () => {
  it('fundamentação do tipo caindo veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const worse = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      breakdown: base.breakdown.map((b, i) => (i === 0 ? { ...b, groundingMean: b.groundingMean - 0.5 } : b)),
    };
    const cmp = compareReports(base, worse);
    expect(cmp.regressions.some((r) => r.endsWith('.groundingMean'))).toBe(true);
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline abstenção na comparação', () => {
  it('abstenção piorando veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const built = buildBaselineReport(dataset, run);
    const base = { ...built, abstention: { total: built.abstention.total, correct: built.abstention.total } };
    const worse = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      abstention: { total: base.abstention.total, correct: 0 },
    };
    const cmp = compareReports(base, worse);
    expect(cmp.regressions).toContain('abstentionRate');
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline README', () => {
  it('documenta limiares e regra de veto', () => {
    const readme = readFileSync(
      join(process.cwd(), 'tests/evals/rag-baseline/README.md'),
      'utf8',
    );
    expect(readme).toContain('Hit@4 ≥ 0,9');
    expect(readme).toContain('contaminação');
    expect(readme).toContain('veta "candidato melhor"');
  });
});

describe('rag-baseline delta quebrado', () => {
  it('NaN na comparação veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const broken = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1, mrr: Number.NaN },
    };
    const cmp = compareReports(base, broken);
    expect(cmp.regressions).toContain('mrr');
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline tipo sumindo', () => {
  it('tipo ausente no candidato veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const missing = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      breakdown: base.breakdown.slice(1),
    };
    const cmp = compareReports(base, missing);
    expect(cmp.regressions.some((r) => r.endsWith('.missing'))).toBe(true);
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline cobertura do tipo', () => {
  it('menos perguntas do tipo veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const shrunk = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      breakdown: base.breakdown.map((b, i) => (i === 0 ? { ...b, questions: b.questions - 1 } : b)),
    };
    const cmp = compareReports(base, shrunk);
    expect(cmp.regressions.some((r) => r.endsWith('.questions'))).toBe(true);
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline cobertura sem-resposta', () => {
  it('total de abstenção encolhendo veta melhor', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const built = buildBaselineReport(dataset, run);
    const base = { ...built, abstention: { total: 4, correct: 2 } };
    const shrunk = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
      abstention: { total: 2, correct: 2 },
    };
    const cmp = compareReports(base, shrunk);
    expect(cmp.regressions).toContain('abstentionTotal');
    expect(cmp.candidateBetter).toBe(false);
  });
});

describe('rag-baseline séries distintas (R4 opção C)', () => {
  it('método diferente não é comparável e não emite veredito mesmo com métrica superior', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const other = {
      ...base,
      method: 'pgvector-sintetico',
      metrics: { ...base.metrics, contextPrecision: Math.min(1, base.metrics.contextPrecision + 0.1) },
    };
    const cmp = compareReports(base, other);
    expect(cmp.comparable).toBe(false);
    expect(cmp.candidateBetter).toBe(false);
    expect(cmp.deltas).toEqual({});
    expect(cmp.improvements).toEqual([]);
    expect(cmp.regressions).toEqual([]);
    expect(cmp.reason).toContain('séries distintas');
    const md = renderComparisonMarkdown(cmp);
    expect(md).toContain('Não comparável:');
    expect(md).toContain('séries distintas');
    expect(md).not.toContain('candidato melhor');
  });

  it('controle: métodos iguais continuam comparáveis e emitem veredito normal', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const better = {
      ...base,
      metrics: { ...base.metrics, contextPrecision: Math.min(1, base.metrics.contextPrecision + 0.05) },
    };
    const cmp = compareReports(base, better);
    expect(cmp.comparable).toBe(true);
    expect(cmp.reason).toBeUndefined();
    expect(cmp.regressions).toEqual([]);
    expect(cmp.improvements).toContain('contextPrecision');
    expect(cmp.candidateBetter).toBe(true);
    expect(renderComparisonMarkdown(cmp)).toContain('candidato melhor');
  });
});

describe('rag-baseline resumo da comparação', () => {
  it('nomeia regressões que vetam', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const base = buildBaselineReport(dataset, run);
    const worse = { ...base, metrics: { ...base.metrics, hitAt4: base.metrics.hitAt4 - 0.5 } };
    const md = renderComparisonMarkdown(compareReports(base, worse));
    expect(md).toContain('sem ganho comprovado');
    expect(md).toContain('hitAt4');
  });
});

describe('rag-baseline ressalva obrigatória', () => {
  it('relatório sem caveat é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(validateBaselineReport({ ...report, caveat: '  ' }).valid).toBe(false);
    expect(validateBaselineReport(report).valid).toBe(true);
  });
});

describe('rag-baseline aceite malformado', () => {
  it('acceptance sem failures é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(validateBaselineReport({ ...report, acceptance: { passed: true } }).valid).toBe(false);
  });
});

describe('rag-baseline abstenção obrigatória', () => {
  it('relatório sem abstenção é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    const { abstention: _drop, ...rest } = report;
    expect(validateBaselineReport(rest).valid).toBe(false);
  });
});

describe('rag-baseline contaminação obrigatória', () => {
  it('relatório sem contaminação é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    const { distractorContamination: _drop, ...rest } = report;
    expect(validateBaselineReport(rest).valid).toBe(false);
  });
});

describe('rag-baseline quebra obrigatória', () => {
  it('relatório sem quebra por tipo é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    const { breakdown: _drop, ...rest } = report;
    expect(validateBaselineReport(rest).valid).toBe(false);
  });
});

describe('rag-baseline quebra não-vazia', () => {
  it('breakdown vazio é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(validateBaselineReport({ ...report, breakdown: [] }).valid).toBe(false);
  });
});

describe('rag-baseline identificação não-vazia', () => {
  it('method só com espaços é inválido', () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    const report = buildBaselineReport(dataset, run);
    expect(validateBaselineReport({ ...report, method: '  ' }).valid).toBe(false);
  });
});

describe('rag-baseline breakdown inteiro omitido no candidato (ressalva R2/R3 do G4)', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
  const { run } = runLexicalBaseline(dataset, read, 'teste');
  const base = buildBaselineReport(dataset, run);
  const better = {
    ...base,
    metrics: { ...base.metrics, contextPrecision: base.metrics.contextPrecision + 0.1 },
  };

  it('controle: com breakdown íntegro e precisão subindo, candidato é melhor', () => {
    const cmp = compareReports(base, better);
    expect(cmp.regressions).toEqual([]);
    expect(cmp.candidateBetter).toBe(true);
  });

  it('breakdown undefined no candidato (baseline com breakdown) veta melhor', () => {
    const { breakdown: _drop, ...semQuebra } = better;
    const cmp = compareReports(base, semQuebra as typeof better);
    expect(cmp.regressions).toContain('breakdown.missing');
    expect(cmp.candidateBetter).toBe(false);
  });

  it('baseline legado sem breakdown não inventa regressão', () => {
    const { breakdown: _drop, ...legado } = base;
    const cmp = compareReports(legado as typeof base, better);
    expect(cmp.regressions).not.toContain('breakdown.missing');
  });
});

describe('rag-baseline faixa [0,1] exige número finito (ressalva R6 do G4)', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
  const { run } = runLexicalBaseline(dataset, read, 'teste');
  const report = buildBaselineReport(dataset, run);
  const invalidos: unknown[] = [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '0.5', {}, [], false];

  it.each(invalidos.map((v) => [String(v), v]))(
    'distractorContamination=%s é inválido',
    (_label, valor) => {
      const result = validateBaselineReport({ ...report, distractorContamination: valor });
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('distractorContamination fora de [0,1]');
    },
  );

  it.each(invalidos.map((v) => [String(v), v]))(
    'breakdown hitAt4/groundingMean=%s é inválido',
    (_label, valor) => {
      const quebra = report.breakdown.map((entry, index) =>
        index === 0 ? { ...entry, hitAt4: valor, groundingMean: valor } : entry,
      );
      const result = validateBaselineReport({ ...report, breakdown: quebra });
      expect(result.valid).toBe(false);
      expect(result.errors).toContain(`breakdown ${report.breakdown[0].kind} fora de [0,1]`);
    },
  );

  it('null em métrica e em groundingMean já era recusado (typeof number)', () => {
    expect(
      validateBaselineReport({ ...report, metrics: { ...report.metrics, mrr: null } }).valid,
    ).toBe(false);
    expect(validateBaselineReport({ ...report, groundingMean: null }).valid).toBe(false);
  });
});

describe('rag-baseline identificação exige string (ressalva R8 do G4)', () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
  const { run } = runLexicalBaseline(dataset, read, 'teste');
  const report = buildBaselineReport(dataset, run);
  const campos = ['datasetVersion', 'method', 'codeSha', 'caveat'] as const;
  const invalidos: unknown[] = ['  ', '', 123, 1, true, {}, [], null];

  for (const campo of campos) {
    it.each(invalidos.map((v) => [JSON.stringify(v), v]))(
      `${campo}=%s é inválido e não lança`,
      (_label, valor) => {
        const result = validateBaselineReport({ ...report, [campo]: valor });
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
      },
    );
  }

  it('controle: strings válidas continuam validando', () => {
    expect(validateBaselineReport(JSON.parse(JSON.stringify(report))).valid).toBe(true);
  });
});

describe('rag-baseline validação defensiva de entradas malformadas (sem TypeError)', () => {
  const buildValidReport = () => {
    const read = (path: string) =>
      readFileSync(join(process.cwd(), 'tests/evals/rag-baseline', path), 'utf8');
    const { run } = runLexicalBaseline(dataset, read, 'teste');
    return buildBaselineReport(dataset, run);
  };

  it.each([null, 'invalido', 42, []])(
    'abstention=%p retorna inválido sem lançar TypeError',
    (valor) => {
      const report = buildValidReport();
      const result = validateBaselineReport({ ...report, abstention: valor });
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('abstention inválida');
    },
  );

  it.each([null, 'invalido', 42, []])(
    'breakdown contendo item %p retorna inválido sem lançar TypeError',
    (item) => {
      const report = buildValidReport();
      const result = validateBaselineReport({ ...report, breakdown: [item] });
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('breakdown item inválido');
    },
  );

  it('metrics e acceptance malformados (array/primitivo) retornam inválido sem lançar TypeError', () => {
    const report = buildValidReport();
    expect(validateBaselineReport({ ...report, metrics: [] }).valid).toBe(false);
    expect(validateBaselineReport({ ...report, metrics: 'invalido' }).valid).toBe(false);
    expect(validateBaselineReport({ ...report, acceptance: [] }).valid).toBe(false);
    expect(validateBaselineReport({ ...report, acceptance: 'invalido' }).valid).toBe(false);
  buildRagBreakdown,
  computeDistractorContamination,
  parseRagBaselineRun,
  RAG_CANDIDATE_CATEGORIES,
} from '../../evals/rag-baseline/metrics.js';
const SHA40 = 'a'.repeat(40);
function validRun(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    method: 'hybrid-rrf',
    datasetVersion: 'golden-v1',
    codeSha: SHA40,
    distractorContamination: 0.25,
    candidates: [
      { category: 'relevant' },
      { category: 'relevant' },
      { category: 'relevant' },
      { category: 'distractor' },
    ...overrides,
}
describe('73 Numa — baseline RAG mínimo (B2-01..03)', () => {
  describe('B2-01 breakdown', () => {
    it('sem candidatos: toda categoria presente com zero/sem-dados explícito', () => {
      const breakdown = buildRagBreakdown([]);
      expect(breakdown.entries.map((entry) => entry.category)).toEqual([
        ...RAG_CANDIDATE_CATEGORIES,
      ]);
      for (const entry of breakdown.entries) {
        expect(entry.n).toBe(0);
        expect(entry.denominator).toBe(0);
        expect(entry.rate).toBeNull();
        expect(entry.noData).toBe(true);
      expect(breakdown.reconciled).toBe(true);
      expect(computeDistractorContamination(breakdown)).toBeNull();
    it('conta por categoria com n/denominador e reconcilia a soma', () => {
      const breakdown = buildRagBreakdown([
        { category: 'relevant' },
        { category: ' Distractor ' },
        { category: 'irrelevant' },
        { category: 'relevant' },
      ]);
      const byCategory = Object.fromEntries(
        breakdown.entries.map((entry) => [entry.category, entry]),
      expect(byCategory.relevant).toMatchObject({ n: 2, denominator: 4, rate: 0.5 });
      expect(byCategory.distractor).toMatchObject({ n: 1, denominator: 4, rate: 0.25 });
      expect(byCategory.unknown).toMatchObject({ n: 0, denominator: 4, rate: 0 });
      expect(breakdown.reconciled).toBe(true);
      expect(breakdown.veto).toBe(false);
      expect(computeDistractorContamination(breakdown)).toBe(0.25);
    it('candidato sem tipo/desconhecido é explícito em unknown e veta', () => {
      const breakdown = buildRagBreakdown([
        { category: 'relevant' },
        {},
        { category: 'categoria-inventada' },
        null,
      ]);
      const unknown = breakdown.entries.find((entry) => entry.category === 'unknown');
      expect(unknown).toMatchObject({ n: 3, denominator: 4 });
      expect(breakdown.reconciled).toBe(true);
      expect(breakdown.veto).toBe(true);
      expect(breakdown.vetoReasons.join(' ')).toContain('unknown');
  describe('B2-02 distractorContamination', () => {
    it.each([
      ['null', null],
      ['ausente', undefined],
      ['string numérica (sem coerção)', '0.25'],
      ['NaN', Number.NaN],
      ['abaixo de 0', -0.01],
      ['acima de 1', 1.01],
    ])('rejeita %s como inconclusivo nomeando o campo', (_label, value) => {
      const run = validRun();
      if (value === undefined) delete run.distractorContamination;
      else run.distractorContamination = value;
      const result = parseRagBaselineRun(run);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.inconclusive).toBe(true);
        expect(result.canPromote).toBe(false);
        expect(result.errors.map((error) => error.field)).toContain('distractorContamination');
    it('aceita os extremos 0 e 1', () => {
      for (const value of [0, 1]) {
        const result = parseRagBaselineRun(validRun({ distractorContamination: value }));
        expect(result.ok).toBe(true);
  describe('B2-03 schema method/datasetVersion/codeSha', () => {
    it('preserva original e normaliza só para comparação (trim/lowercase)', () => {
      const result = parseRagBaselineRun(
        validRun({ method: '  Hybrid-RRF ', datasetVersion: ' Golden-V1', codeSha: 'A'.repeat(40) }),
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.method).toBe('  Hybrid-RRF ');
        expect(result.value.normalized.method).toBe('hybrid-rrf');
        expect(result.value.normalized.datasetVersion).toBe('golden-v1');
        expect(result.value.normalized.codeSha).toBe(SHA40);
        expect(result.value.canPromote).toBe(true);
    it('codeSha null é ausência declarada; ausente ou curto reprova nomeando o campo', () => {
      const declared = parseRagBaselineRun(validRun({ codeSha: null }));
      expect(declared.ok).toBe(true);
      if (declared.ok) expect(declared.value.normalized.codeSha).toBeNull();
      const missing = validRun();
      delete missing.codeSha;
      for (const run of [missing, validRun({ codeSha: 'abc123' }), validRun({ codeSha: 42 })]) {
        const result = parseRagBaselineRun(run);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.errors.map((error) => error.field)).toContain('codeSha');
        }
    it.each([
      ['method vazio após trim', { method: '   ' }, 'method'],
      ['method não-string sem TypeError', { method: 42 }, 'method'],
      ['datasetVersion ausente', { datasetVersion: undefined }, 'datasetVersion'],
      ['datasetVersion só espaços', { datasetVersion: '  ' }, 'datasetVersion'],
    ])('rejeita %s nomeando o campo', (_label, overrides, field) => {
      const run = validRun(overrides);
      if (overrides.datasetVersion === undefined) delete run.datasetVersion;
      expect(() => parseRagBaselineRun(run)).not.toThrow();
      const result = parseRagBaselineRun(run);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.map((error) => error.field)).toContain(field);
    it('entrada não-objeto reprova sem lançar', () => {
      for (const input of [null, undefined, 42, 'run', []]) {
        expect(() => parseRagBaselineRun(input)).not.toThrow();
        expect(parseRagBaselineRun(input).ok).toBe(false);
    it('veto do breakdown e corrida sem candidatos não promovem', () => {
      const vetoed = parseRagBaselineRun(
        validRun({ candidates: [{ category: 'relevant' }, {}] }),
      expect(vetoed.ok).toBe(true);
      if (vetoed.ok) expect(vetoed.value.canPromote).toBe(false);
      const empty = parseRagBaselineRun(validRun({ candidates: [] }));
      expect(empty.ok).toBe(true);
      if (empty.ok) {
        expect(empty.value.canPromote).toBe(false);
        expect(empty.value.breakdown.entries).toHaveLength(RAG_CANDIDATE_CATEGORIES.length);
  });
});

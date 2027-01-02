/**
 * Minuta do parecer do piloto a partir do livro de shadow.
 *
 * Parecer devido até 7 dias após os gates (decisão do Marcelo,
 * 2026-12-13). A minuta só organiza números já registrados — não aprova
 * nada: com shadow incompleto ou sem CI verde ela declara INCOMPLETO e
 * lista o que falta; a decisão de produção continua do Marcelo e o G4
 * continua do Silas.
 */
import { assessShadowLedger, type ShadowLedgerEntry } from './pii-shadow-ledger.js';

export interface ParecerDraftInput {
  codeSha: string;
  ciGreenOn: string | null;
  entries: readonly ShadowLedgerEntry[];
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(2).replace('.', ',')}%`;
}

export function renderParecerDraft(input: ParecerDraftInput): string {
  const assessment = assessShadowLedger(input.entries, input.ciGreenOn ?? undefined);
  const worst = (fn: (entry: ShadowLedgerEntry) => number, fallback: number) =>
    input.entries.length ? Math.max(...input.entries.map(fn)) : fallback;
  const bestRecall = input.entries.length
    ? Math.min(...input.entries.map((e) => e.report.tier1Recall))
    : 0;
  const status =
    assessment.shadowComplete && assessment.parecerDueOn ? 'PRONTO PARA PARECER' : 'INCOMPLETO';
  const lines = [
    '# Parecer — enforce piloto de guardrails PII (minuta)',
    '',
    `Status: **${status}**`,
    `SHA do código observado: \`${input.codeSha}\``,
    `Shadow corrido: ${assessment.consecutiveSatisfactoryDays}/7 dias satisfatórios` +
      (assessment.shadowCompletedOn ? ` (completo em ${assessment.shadowCompletedOn})` : ''),
    `CI verde no head exato: ${input.ciGreenOn ?? 'NÃO REGISTRADO'}`,
    `Parecer devido até: ${assessment.parecerDueOn ?? 'aguardando gates'}`,
    '',
    '## Números registrados (sintético, só contadores)',
    '',
    `- Recall Tier 1 (pior dia): ${pct(bestRecall)} — critério ≥ 99,00%`,
    `- Vazamento de avaliação (pior dia): ${pct(worst((e) => e.report.evaluationLeakage, 1))} — critério ≤ 1,00%`,
    `- Falsos positivos (pior dia): ${pct(worst((e) => e.report.falsePositiveRate, 1))} — critério ≤ 2,00%`,
    `- Canário sintético (pior dia): ${pct(worst((e) => e.report.syntheticCanaryLeakage, 1))} — critério 0,00%`,
    `- Perda vs. legado (pior dia): ${pct(worst((e) => e.report.legacyLossRate, 1))} — critério 0,00%`,
    `- Latência p95 (pior dia registrado): ${
      input.entries.some((e) => e.report.latencyMsP95 !== undefined)
        ? `${worst((e) => e.report.latencyMsP95 ?? 0, 0)
            .toFixed(2)
            .replace('.', ',')} ms`
        : 'NÃO REGISTRADO'
    } — critério ≤ 100 ms`,
    '',
    '## Pendências',
    '',
    ...(assessment.failures.length
      ? assessment.failures.map((failure) => `- ${failure}`)
      : ['- Nenhuma pendência de gate registrada.']),
    '',
    'Produção e enforce real: decisão do Marcelo. G4: Silas (09).',
    '',
  ];
  return lines.join('\n');
}

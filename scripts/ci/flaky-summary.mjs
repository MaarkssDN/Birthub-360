#!/usr/bin/env node
// G4 (Luma 05) — Registro de flaky por run, report-only.
//
// Lê o JSON do reporter do Playwright, classifica cada teste pelo resultado
// final e pelo número de tentativas (passou com >1 tentativa = flaky),
// escreve o resumo no $GITHUB_STEP_SUMMARY (quando presente) e emite
// ::warning:: por teste flaky.
//
// Exit 0 SEMPRE, por desenho: quem reprova o job é o exit do Playwright.
// Este script nunca mascara falha nem cria falha nova — JSON ausente ou
// ilegível vira aviso no resumo. Quarentena de flaky é política separada,
// com dono e prazo; aqui só nasce a evidência por run.
//
// Uso: node scripts/ci/flaky-summary.mjs <arquivo.json> [rótulo]

import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [file, label = 'Playwright'] = process.argv.slice(2);

function summary(lines) {
  const text = lines.join('\n') + '\n';
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  }
}

function collectTests(suite, out) {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const results = test.results ?? [];
      const last = results[results.length - 1];
      out.push({
        title: spec.title ?? '(sem título)',
        file: spec.file ?? suite.file ?? '(sem arquivo)',
        attempts: results.length,
        finalStatus: last?.status ?? 'unknown',
        outcome: test.status ?? 'unknown',
      });
    }
  }
  for (const child of suite.suites ?? []) collectTests(child, out);
  return out;
}

if (!file || !existsSync(file)) {
  summary([
    `## Flaky — ${label}`,
    '',
    `Arquivo de resultados \`${file ?? '(não informado)'}\` ausente; registro de flaky não gerado neste run.`,
  ]);
  process.exit(0);
}

let report;
try {
  report = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  summary([
    `## Flaky — ${label}`,
    '',
    `Arquivo de resultados \`${file}\` ilegível (${error.message}); registro de flaky não gerado neste run.`,
  ]);
  process.exit(0);
}

const tests = (report.suites ?? []).flatMap((suite) => collectTests(suite, []));
const flaky = tests.filter(
  (t) => t.attempts > 1 && (t.finalStatus === 'passed' || t.outcome === 'flaky'),
);
const failed = tests.filter((t) =>
  ['failed', 'timedOut', 'interrupted'].includes(t.finalStatus),
);

const lines = [
  `## Flaky — ${label}`,
  '',
  `- Testes: ${tests.length}`,
  `- Flaky (passou após retry): ${flaky.length}`,
  `- Falhos no resultado final: ${failed.length}`,
];

if (flaky.length > 0) {
  lines.push('', '| Teste | Arquivo | Tentativas |', '|---|---|---|');
  for (const t of flaky) {
    lines.push(`| ${t.title} | \`${t.file}\` | ${t.attempts} |`);
    console.log(
      `::warning title=Teste flaky (${label})::${t.title} (${t.file}) passou após ${t.attempts} tentativas`,
    );
  }
}

summary(lines);
process.exit(0);

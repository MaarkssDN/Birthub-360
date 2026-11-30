#!/usr/bin/env node
// ONDA-020 / DEC-03 / PEND-112 — Gate "Security Gate" (job de CI homônimo).
//
// Falha (exit 1) quando qualquer uma destas condições ocorrer:
//   1. suíte ausente: tests/security/security-inventory.json ou
//      vitest.security.config.ts inexistentes, ou nenhum arquivo *.test.ts
//      encontrado em tests/security/;
//   2. divergência de inventário: o conjunto de arquivos de teste em disco
//      difere do inventário aprovado, ou a contagem de casos executados por
//      arquivo difere do esperado;
//   3. falha de segurança: qualquer caso com status failed;
//   4. skip sem justificativa: casos pending/todo só são aceitos se listados
//      em inventory.allowedSkips (registro formal de justificativa aprovada);
//   5. falha de preparação de ambiente: o Vitest não produzir relatório JSON
//      válido (crash de setup, import quebrado, env ausente etc.);
//   6. Vitest com código de saída != 0 (ex.: erro não tratado com JSON
//      "success: true") — fail-closed; relatório antigo é apagado antes.
//
// O relatório JSON completo fica em reports/security-gate/vitest-report.json
// (evidência individual por caso, exigida pela T03 da onda).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SECURITY_DIR = path.join(REPO_ROOT, 'tests', 'security');
const INVENTORY_PATH = path.join(SECURITY_DIR, 'security-inventory.json');
const CONFIG_PATH = path.join(REPO_ROOT, 'vitest.security.config.ts');
const REPORT_DIR = path.join(REPO_ROOT, 'reports', 'security-gate');
const REPORT_PATH = path.join(REPORT_DIR, 'vitest-report.json');

const failures = [];
const fail = (msg) => {
  failures.push(msg);
  console.error(`[security-gate] FALHA: ${msg}`);
};
const info = (msg) => console.log(`[security-gate] ${msg}`);

// --- 1. Pré-requisitos da suíte -------------------------------------------
if (!existsSync(INVENTORY_PATH)) fail(`inventário ausente: ${path.relative(REPO_ROOT, INVENTORY_PATH)}`);
if (!existsSync(CONFIG_PATH)) fail(`config ausente: ${path.relative(REPO_ROOT, CONFIG_PATH)}`);
if (!existsSync(SECURITY_DIR)) fail('diretório tests/security/ ausente');
if (failures.length) {
  console.error(`[security-gate] suíte de segurança não encontrada — ${failures.length} problema(s) de preparação`);
  process.exit(1);
}

const inventory = JSON.parse(readFileSync(INVENTORY_PATH, 'utf8'));
const expectedFiles = Object.keys(inventory.files ?? {}).sort();
const allowedSkips = new Set(inventory.allowedSkips ?? []);

const onDisk = readdirSync(SECURITY_DIR, { recursive: true })
  .map((p) => p.split(path.sep).join('/'))
  .filter((p) => p.endsWith('.test.ts'))
  .map((p) => `tests/security/${p}`)
  .sort();

if (onDisk.length === 0) fail('nenhum arquivo *.test.ts encontrado em tests/security/');

const missing = expectedFiles.filter((f) => !onDisk.includes(f));
const extra = onDisk.filter((f) => !expectedFiles.includes(f));
for (const f of missing) fail(`arquivo do inventário ausente em disco: ${f}`);
for (const f of extra) fail(`arquivo de teste fora do inventário aprovado: ${f}`);

if (failures.length) {
  console.error('[security-gate] divergência de inventário — execução abortada antes do Vitest');
  process.exit(1);
}
info(`inventário OK: ${expectedFiles.length} arquivo(s), ${inventory.totalCases} caso(s) esperados`);

// --- 2. Execução da suíte --------------------------------------------------
mkdirSync(REPORT_DIR, { recursive: true });
rmSync(REPORT_PATH, { force: true });
const vitestArgs = [
  'vitest',
  'run',
  '-c',
  'vitest.security.config.ts',
  '--reporter=default',
  '--reporter=json',
  `--outputFile.json=${REPORT_PATH}`,
];
info(`executando: npx ${vitestArgs.join(' ')}`);
const run = spawnSync('npx', vitestArgs, {
  cwd: REPO_ROOT,
  shell: true,
  encoding: 'utf8',
  env: { ...process.env, CI: process.env.CI ?? 'true' },
  maxBuffer: 64 * 1024 * 1024,
});
if (run.stdout) process.stdout.write(run.stdout);
if (run.stderr) process.stderr.write(run.stderr);
if (run.status !== 0) fail(`Vitest saiu com código ${run.status} (signal=${run.signal ?? 'none'}) — erro não tratado ou falha da suíte`);

// --- 3. Falha de preparação de ambiente ------------------------------------
if (!existsSync(REPORT_PATH)) {
  fail(
    `Vitest não produziu relatório JSON (exit=${run.status}, signal=${run.signal ?? 'none'}) — ` +
      'falha de preparação de ambiente ou crash da suíte',
  );
  console.error('[security-gate] REPROVADO');
  process.exit(1);
}

let report;
try {
  report = JSON.parse(readFileSync(REPORT_PATH, 'utf8'));
} catch (err) {
  fail(`relatório JSON inválido: ${err.message}`);
  console.error('[security-gate] REPROVADO');
  process.exit(1);
}

// --- 4. Contagem executada × inventário ------------------------------------
const total = report.numTotalTests ?? 0;
const failed = report.numFailedTests ?? 0;
const pending = report.numPendingTests ?? 0;
const todo = report.numTodoTests ?? 0;

if (total !== inventory.totalCases) {
  fail(`contagem divergente: executados=${total}, inventário=${inventory.totalCases}`);
}

const perFile = new Map();
for (const tr of report.testResults ?? []) {
  const rel = path.relative(REPO_ROOT, tr.name).split(path.sep).join('/');
  const assertions = tr.assertionResults ?? [];
  perFile.set(rel, assertions);
}
for (const [file, meta] of Object.entries(inventory.files ?? {})) {
  const assertions = perFile.get(file);
  if (!assertions) {
    fail(`arquivo do inventário não coletado pelo Vitest: ${file}`);
    continue;
  }
  if (assertions.length !== meta.cases) {
    fail(`contagem divergente em ${file}: executados=${assertions.length}, inventário=${meta.cases}`);
  }
}

// --- 5. Falhas e skips ------------------------------------------------------
if (failed > 0) {
  const failedTitles = (report.testResults ?? [])
    .flatMap((tr) => (tr.assertionResults ?? []).filter((a) => a.status === 'failed'))
    .map((a) => a.fullName ?? a.title ?? '?');
  fail(`${failed} caso(s) de segurança falharam:\n    - ${failedTitles.join('\n    - ')}`);
}

const skippedAssertions = (report.testResults ?? [])
  .flatMap((tr) => (tr.assertionResults ?? []).filter((a) => a.status === 'pending' || a.status === 'todo' || a.status === 'skipped'))
  .map((a) => a.fullName ?? a.title ?? '?');
const unjustified = skippedAssertions.filter((t) => !allowedSkips.has(t));
if (unjustified.length > 0) {
  fail(`${unjustified.length} caso(s) skipped/pending sem justificativa aprovada em allowedSkips:\n    - ${unjustified.join('\n    - ')}`);
}

// --- 6. Veredito ------------------------------------------------------------
writeFileSync(
  path.join(REPORT_DIR, 'security-gate-summary.json'),
  JSON.stringify(
    {
      gate: 'Security Gate — tests/security',
      timestamp: new Date().toISOString(),
      vitestExit: run.status,
      totalTests: total,
      failedTests: failed,
      pendingTests: pending,
      todoTests: todo,
      skippedAssertions: skippedAssertions.length,
      inventoryTotal: inventory.totalCases,
      verdict: failures.length === 0 ? 'APPROVED' : 'REJECTED',
      failures,
    },
    null,
    2,
  ),
);

if (failures.length > 0) {
  console.error(`[security-gate] REPROVADO — ${failures.length} problema(s). Relatório: ${path.relative(REPO_ROOT, REPORT_PATH)}`);
  process.exit(1);
}
info(`APROVADO — ${total}/${inventory.totalCases} casos executados, 0 falhas, 0 skips injustificados`);
process.exit(0);

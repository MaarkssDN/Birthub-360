#!/usr/bin/env node
// ONDA-046 — detecta caminhos pessoais absolutos (C:\Users\<nome>, /Users/<nome>, /home/<nome>) em
// skills, prompts e governança. Advisory + baseline: achados já existentes ficam no baseline e
// só achados NOVOS reprovam em `--strict`. Placeholders (<user>, %USERPROFILE%, ~, Public) são aceitos.
// Proveniência: conceito do validate-no-personal-paths do ECC (SHA 4adeee6732a12d1540f49a4d50a38ce8c97f9a53, MIT);
// implementação independente — ver .agents/runs/onda-046-proveniencia.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTracked, readText } from './lib/scan-files.mjs';

export const DEFAULT_SCOPE = [
  '.agents/skills/',
  '.claude/skills/',
  '.agents/prompts/',
  'docs/orchestration/',
  'AGENTS.md',
  'CLAUDE.md',
];
export const BASELINE_FILE = '.agents/runs/onda-046-no-personal-paths-baseline.json';

const ALLOWED_USERS = new Set([
  'public',
  'default',
  'user',
  'username',
  'seu-usuario',
  'you',
  'all users',
  'nome',
  'name',
  'usuario',
]);
const PATTERNS = [
  /[A-Za-z]:[\\/]+Users[\\/]+([^\\/\s"'`<>%$]+)/g,
  /(?<![A-Za-z0-9_.-])\/Users\/([^/\s"'`<>%$]+)/g,
  /(?<![A-Za-z0-9_.-])\/home\/([^/\s"'`<>%$]+)/g,
];

/** Retorna [{line, user, match}] de caminhos pessoais reais (exclui placeholders). */
export function scanPersonalPaths(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((lineText, i) => {
    for (const re of PATTERNS) {
      re.lastIndex = 0;
      for (const m of lineText.matchAll(re)) {
        const user = m[1];
        if (ALLOWED_USERS.has(user.toLowerCase()) || /^[{[(*]/.test(user) || /^\.\.\.?$/.test(user))
          continue;
        findings.push({ line: i + 1, user, match: m[0] });
      }
    }
  });
  return findings;
}

export function countByFile(repoRoot, scope = DEFAULT_SCOPE) {
  const counts = {};
  for (const f of listTracked(repoRoot, scope)) {
    const text = readText(repoRoot, f);
    if (text == null) continue;
    const n = scanPersonalPaths(text).length;
    if (n > 0) counts[f] = n;
  }
  return counts;
}

/** Achados novos = arquivos/contagens acima do baseline. */
export function diffAgainstBaseline(current, baseline) {
  const added = [];
  for (const [file, n] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (n > allowed) added.push({ file, count: n, baseline: allowed });
  }
  return added;
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const current = countByFile(root);
  if (argv.includes('--write-baseline')) {
    writeFileSync(
      join(root, BASELINE_FILE),
      `${JSON.stringify({ generatedBy: 'validate-no-personal-paths', files: current }, null, 2)}\n`,
    );
  }
  let baseline = {};
  try {
    baseline = JSON.parse(readFileSync(join(root, BASELINE_FILE), 'utf8')).files ?? {};
  } catch {
    /* sem baseline: tudo é novo */
  }
  const added = diffAgainstBaseline(current, baseline);
  const total = Object.values(current).reduce((a, b) => a + b, 0);
  console.log(
    JSON.stringify(
      {
        check: 'no-personal-paths',
        mode: 'advisory',
        totalFindings: total,
        filesWithFindings: Object.keys(current).length,
        newVsBaseline: added,
      },
      null,
      2,
    ),
  );
  process.exit(added.length > 0 && argv.includes('--strict') ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

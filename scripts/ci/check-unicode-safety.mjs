#!/usr/bin/env node
// ONDA-046 — detecta caracteres Unicode invisíveis/BiDi em skills, prompts, governança e scripts
// (vetor de prompt injection / "trojan source"). Advisory por padrão; `--strict` retorna 1 se houver achado.
// Proveniência: conceito do check-unicode-safety do ECC (SHA 4adeee6732a12d1540f49a4d50a38ce8c97f9a53, MIT).
// Implementação independente (não é cópia vendorizada) — ver .agents/runs/onda-046-proveniencia.json.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTracked, readText } from './lib/scan-files.mjs';

export const DEFAULT_SCOPE = [
  '.agents/',
  '.claude/',
  'docs/orchestration/',
  'scripts/',
  'AGENTS.md',
  'CLAUDE.md',
];

// [início, fim, categoria]
const RANGES = [
  [0x200b, 0x200f, 'zero-width/marca-direcional'],
  [0x202a, 0x202e, 'bidi-embedding/override'],
  [0x2060, 0x2064, 'word-joiner/invisível'],
  [0x2066, 0x2069, 'bidi-isolate'],
  [0x00ad, 0x00ad, 'soft-hyphen'],
  [0x180e, 0x180e, 'mongolian-vowel-separator'],
  [0xe0000, 0xe007f, 'tag-characters'],
];

/** Retorna achados {line, col, codePoint, category}. U+FEFF só é aceito como BOM no início do arquivo. */
export function scanUnicode(text) {
  const findings = [];
  let line = 1;
  let col = 0;
  let index = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    col += 1;
    if (cp === 0x0a) {
      line += 1;
      col = 0;
    } else {
      let category = null;
      if (cp === 0xfeff && index !== 0) category = 'bom-no-meio-do-arquivo';
      else for (const [a, b, name] of RANGES) if (cp >= a && cp <= b) category = name;
      if (category)
        findings.push({
          line,
          col,
          codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
          category,
        });
    }
    index += ch.length;
  }
  return findings;
}

// Severidade: soft-hyphen é só ruído de copy/paste (info); os demais podem ocultar instruções (alta).
export const severityOf = (category) => (category === 'soft-hyphen' ? 'info' : 'alta');

// Dados de teste legítimos (strings BiDi/ZWJ usadas como entrada de "tours" exploratórios). Não editar o conteúdo.
export const ALLOWED_FILES = new Map([
  [
    '.agents/skills/exploratory-testing/references/tours.md',
    'dados de teste: strings BiDi/ZWJ de tour exploratório',
  ],
]);

export function actionable(findings) {
  return findings.filter((f) => severityOf(f.category) === 'alta' && !ALLOWED_FILES.has(f.file));
}

export function scanRepo(repoRoot, scope = DEFAULT_SCOPE) {
  const results = [];
  for (const f of listTracked(repoRoot, scope)) {
    const text = readText(repoRoot, f);
    if (text == null) continue;
    for (const finding of scanUnicode(text)) results.push({ file: f, ...finding });
  }
  return results;
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const findings = scanRepo(root);
  const byCat = {};
  for (const f of findings) byCat[f.category] = (byCat[f.category] ?? 0) + 1;
  const act = actionable(findings);
  console.log(
    JSON.stringify(
      {
        check: 'unicode-safety',
        mode: 'advisory',
        total: findings.length,
        byCategory: byCat,
        actionable: act.length,
        allowlisted: [...ALLOWED_FILES.keys()],
        sample: act.slice(0, 20),
      },
      null,
      2,
    ),
  );
  process.exit(act.length > 0 && argv.includes('--strict') ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

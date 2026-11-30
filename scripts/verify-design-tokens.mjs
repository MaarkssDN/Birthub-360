#!/usr/bin/env node
/**
 * verify:design-tokens — gate de divergência de identidade visual (Etapa 02).
 *
 * Conta literais hex (#rgb/#rgba/#rrggbb/#rrggbbaa) fora da camada de tokens
 * e falha se a contagem de qualquer arquivo aumentar em relação à baseline.
 * A baseline é um "ratchet": divergências legadas ficam congeladas e novas
 * são bloqueadas. Reduza com `--write-baseline` após saneamento.
 *
 * Escopo: src recursivo em {ts,tsx,css} — exclui src/styles (definição de
 * tokens), testes, stories e mocks.
 *
 * Uso:
 *   node scripts/verify-design-tokens.mjs              # verifica vs baseline
 *   node scripts/verify-design-tokens.mjs --write-baseline
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const BASELINE = join(ROOT, 'scripts', 'ci', 'design-tokens-baseline.json');
const WRITE = process.argv.includes('--write-baseline');
const EXT = new Set(['.ts', '.tsx', '.css']);
const SKIP_DIR = /(^|[\\/])(styles|__tests__|__mocks__|test|tests|stories)([\\/]|$)/;
const SKIP_FILE = /\.(test|spec|stories)\.[tj]sx?$|\.d\.ts$/;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) {
      if (!SKIP_DIR.test(p)) yield* walk(p);
    } else if (EXT.has(p.slice(p.lastIndexOf('.'))) && !SKIP_FILE.test(p)) {
      yield p;
    }
  }
}

const counts = {};
for (const file of walk(SRC)) {
  const text = readFileSync(file, 'utf8');
  const n = (text.match(HEX) || []).length;
  if (n > 0) counts[relative(ROOT, file).replaceAll('\\', '/')] = n;
}

if (WRITE) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(
    `[design-tokens] baseline gravada: ${Object.keys(counts).length} arquivos, ${Object.values(counts).reduce((a, b) => a + b, 0)} hex`,
  );
  process.exit(0);
}

let base;
try {
  base = JSON.parse(readFileSync(BASELINE, 'utf8'));
} catch {
  console.error('[design-tokens] baseline ausente — rode com --write-baseline primeiro');
  process.exit(2);
}

const regressions = [];
let total = 0;
for (const [file, n] of Object.entries(counts)) {
  total += n;
  const allowed = base[file] ?? 0;
  if (n > allowed) regressions.push(`${file}: ${allowed} -> ${n} (+${n - allowed})`);
}

if (regressions.length) {
  console.error(`[design-tokens] FAIL — ${regressions.length} arquivo(s) com novos literais hex:`);
  for (const r of regressions) console.error(`  ${r}`);
  console.error('Use tokens (--brand, --ink-*, --neon-*, --glass-*, .type-*) em vez de hex.');
  process.exit(1);
}
console.log(`[design-tokens] OK — ${total} hex congelados na baseline, nenhuma divergência nova`);

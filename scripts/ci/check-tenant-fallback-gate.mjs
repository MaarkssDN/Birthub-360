#!/usr/bin/env node
/**
 * Grep-gate de tenant (H70, residual IA/enxame): proíbe regressão de tenant
 * default/fallback no código de produção do enxame e do voice-runtime.
 *
 * Tenant válido vem só do contexto autenticado (getTenantId() fail-closed).
 * São violações, em src/features/intelligence/** e src/lib/voice-runtime/**:
 *   - literal `org_default` (tenant placeholder que despacha para org fantasma);
 *   - `getTenantId() || ...` (fallback para tenant vindo de argumento/chamador).
 *
 * Arquivos de teste (__tests__/, *.test.*, *.spec.*) ficam fora: fixture pode
 * citar o padrão para provar a rejeição. Sem allowlist: hoje há zero ocorrências
 * em produção nesses caminhos; ocorrência nova deve ser corrigida, não isentada.
 *
 * Uso:
 *   node scripts/ci/check-tenant-fallback-gate.mjs [raiz]
 * Sai 1 listando arquivo:linha de cada violação; 0 se limpo.
 * O teste unitário tests/unit/scripts/check-tenant-fallback-gate.test.ts roda
 * esta varredura na árvore real dentro do test:unit que o CI já executa.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SCAN_DIRS = ['src/features/intelligence', 'src/lib/voice-runtime'];

const SOURCE_PATTERN = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST_PATTERN = /(^|\/)__tests__\/|\.(test|spec)\.[tj]sx?$/;

export const VIOLATION_PATTERNS = [
  { name: 'org_default', regex: /\borg_default\b/ },
  { name: 'getTenantId() || fallback', regex: /\bgetTenantId\s*\(\s*\)\s*\|\|/ },
];

/** Violações num conteúdo já lido: [{ line, pattern, text }]. */
export function scanContent(content) {
  const violations = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    for (const { name, regex } of VIOLATION_PATTERNS) {
      if (regex.test(lines[i])) {
        violations.push({ line: i + 1, pattern: name, text: lines[i].trim() });
      }
    }
  }
  return violations;
}

function listProductionFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') {
        files.push(...listProductionFiles(full));
      }
    } else if (SOURCE_PATTERN.test(entry.name) && !TEST_PATTERN.test(full)) {
      files.push(full);
    }
  }
  return files;
}

/**
 * Varre SCAN_DIRS sob `root`. Retorna [{ file (relativo a root), line, pattern, text }].
 * Diretório ausente é erro explícito (fail-closed), nunca passe silencioso.
 */
export function scanTree(root) {
  const violations = [];
  for (const scanDir of SCAN_DIRS) {
    const absDir = path.join(root, scanDir);
    if (!statSync(absDir, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`diretório de varredura ausente: ${scanDir} (raiz: ${root})`);
    }
    for (const file of listProductionFiles(absDir)) {
      for (const v of scanContent(readFileSync(file, 'utf8'))) {
        violations.push({ file: path.relative(root, file), ...v });
      }
    }
  }
  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const violations = scanTree(root);
  if (violations.length > 0) {
    console.error('[tenant-gate] Tenant default/fallback proibido em produção:');
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.pattern}] ${v.text}`);
    }
    console.error(
      'Tenant vem só do contexto autenticado, fail-closed sem contexto. Remova o fallback.',
    );
    process.exit(1);
  }
  console.log(
    `[tenant-gate] Nenhum org_default/getTenantId() || em produção (${SCAN_DIRS.join(', ')}).`,
  );
}

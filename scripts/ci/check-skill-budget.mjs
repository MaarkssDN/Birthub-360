#!/usr/bin/env node
// ONDA-046 — orçamento de tokens do catálogo de skills (advisory).
// Mede (a) baseline = nome+descrição de TODAS as skills carregadas eagerly e
// (b) lean@1 = texto eager renderizado a partir de .agents/context-profiles/lean@1.json.
// Contagem: estimativa chars/4 (reprodutível, igual ao relatório V3) e BPE cl100k_base
// via js-tiktoken quando disponível (dependência transitiva; não adicionada ao package.json).
// Uso: node scripts/ci/check-skill-budget.mjs [--profile lean@1] [--write <arquivo.json>] [--strict]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eagerLine, readCatalog } from './lib/skill-catalog.mjs';

export const estimateTokens = (text) => Math.ceil(text.length / 4);

let bpeEncoder;
export function bpeTokens(text) {
  if (bpeEncoder === undefined) {
    try {
      const require = createRequire(import.meta.url);
      bpeEncoder = require('js-tiktoken').getEncoding('cl100k_base');
    } catch {
      bpeEncoder = null;
    }
  }
  return bpeEncoder ? bpeEncoder.encode(text).length : null;
}

/** Renderiza o texto eager de um perfil: roteador + linhas das skills do núcleo (descrição truncada). */
export function renderEager(profile, skills) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const max = profile.eager.maxDescriptionChars ?? 90;
  const missing = [];
  const lines = [profile.eager.router.trim()];
  for (const id of profile.eager.skills) {
    const s = byId.get(id);
    if (!s) {
      missing.push(id);
      continue;
    }
    const desc =
      s.description.length > max ? `${s.description.slice(0, max - 1).trimEnd()}…` : s.description;
    lines.push(eagerLine({ ...s, description: desc }));
  }
  return { text: lines.join('\n'), missing };
}

export function measure(repoRoot, profileId = 'lean@1') {
  const { skills, perRoot } = readCatalog(repoRoot);
  const baselineText = skills.map(eagerLine).join('\n');
  const profile = JSON.parse(
    readFileSync(join(repoRoot, `.agents/context-profiles/${profileId}.json`), 'utf8'),
  );
  const { text: leanText, missing } = renderEager(profile, skills);
  const base = {
    chars: baselineText.length,
    tokensEst: estimateTokens(baselineText),
    tokensBpe: bpeTokens(baselineText),
  };
  const lean = {
    chars: leanText.length,
    tokensEst: estimateTokens(leanText),
    tokensBpe: bpeTokens(leanText),
  };
  // Piso real: o roteador manda ler skill-triggers.json, então ele conta no orçamento (revisão 78 Oz, O2).
  const triggersPath = join(repoRoot, profile.onDemand?.triggersFile ?? '');
  const triggersFound = Boolean(profile.onDemand?.triggersFile) && existsSync(triggersPath);
  const floorText = triggersFound ? `${leanText}\n${readFileSync(triggersPath, 'utf8')}` : leanText;
  const floor = {
    chars: floorText.length,
    tokensEst: estimateTokens(floorText),
    tokensBpe: bpeTokens(floorText),
  };
  const budget = profile.eagerBudgetTokens;
  const reduction = (a, b) => (a && b != null ? Number((((a - b) / a) * 100).toFixed(2)) : null);
  return {
    profile: profile.id,
    mode: profile.mode,
    skillCount: skills.length,
    perRoot,
    baseline: base,
    lean,
    floor,
    triggersCounted: triggersFound,
    eagerBudgetTokens: budget,
    reductionPctEst: reduction(base.tokensEst, lean.tokensEst),
    reductionPctBpe: reduction(base.tokensBpe, lean.tokensBpe),
    reductionPctFloorEst: reduction(base.tokensEst, floor.tokensEst),
    reductionPctFloorBpe: reduction(base.tokensBpe, floor.tokensBpe),
    withinBudget:
      floor.tokensEst <= budget && (floor.tokensBpe == null || floor.tokensBpe <= budget),
    missingEagerSkills: missing,
    deletedSkills: 0,
  };
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const arg = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const result = measure(root, arg('--profile') ?? 'lean@1');
  const out = arg('--write');
  if (out)
    writeFileSync(
      resolve(out),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), ...result }, null, 2)}\n`,
    );
  console.log(JSON.stringify(result, null, 2));
  const failed = !result.withinBudget || result.missingEagerSkills.length > 0;
  if (failed)
    console.error(
      '[skill-budget] orçamento excedido ou skill eager inexistente (advisory: exit 0 sem --strict)',
    );
  process.exit(failed && argv.includes('--strict') ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

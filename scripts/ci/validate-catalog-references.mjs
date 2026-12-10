#!/usr/bin/env node
// ONDA-046 — valida (somente leitura) a integridade do catálogo: frontmatter, nome==diretório,
// referências a skills/prompts existentes, perfil lean@1 e cobertura do skill-triggers.json.
// Proveniência: conceito do validate-catalog/references do ECC (SHA 4adeee6732a12d1540f49a4d50a38ce8c97f9a53, MIT);
// implementação independente — ver .agents/runs/onda-046-proveniencia.json. Não escreve em disco.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTracked, readText } from './lib/scan-files.mjs';
import { readCatalog } from './lib/skill-catalog.mjs';

const REF_RE = /\.(?:agents|claude)\/skills\/([A-Za-z0-9_.-]+)/g;

export function findSkillRefs(text) {
  return [...new Set([...text.matchAll(REF_RE)].map((m) => m[1]))];
}

export function checkSkills(skills) {
  const issues = [];
  for (const s of skills) {
    if (!s.description) issues.push({ kind: 'sem-description', id: s.id, file: s.file });
    if (s.name !== s.id)
      issues.push({ kind: 'name-diferente-do-diretorio', id: s.id, name: s.name, file: s.file });
  }
  return issues;
}

/** Retorna ids sem nenhum grupo específico (catchAll não conta) e padrões regex inválidos. */
export function checkTriggers(triggers, skillIds) {
  const invalidPatterns = [];
  const groups = triggers.groups.map((g) => ({
    ...g,
    res: g.idPatterns.flatMap((p) => {
      try {
        return [new RegExp(p)];
      } catch {
        invalidPatterns.push({ group: g.id, pattern: p });
        return [];
      }
    }),
  }));
  const routedBySpecific = (id) => groups.some((g) => !g.catchAll && g.res.some((r) => r.test(id)));
  const routedAny = (id) => groups.some((g) => g.res.some((r) => r.test(id)));
  return {
    invalidPatterns,
    unrouted: skillIds.filter((id) => !routedAny(id)),
    onlyCatchAll: skillIds.filter((id) => routedAny(id) && !routedBySpecific(id)),
  };
}

export function validate(repoRoot) {
  const { skills } = readCatalog(repoRoot);
  const ids = new Set(skills.map((s) => s.id));
  const issues = checkSkills(skills);
  const triggers = JSON.parse(
    readFileSync(join(repoRoot, '.agents/context-profiles/skill-triggers.json'), 'utf8'),
  );
  const profile = JSON.parse(
    readFileSync(join(repoRoot, '.agents/context-profiles/lean@1.json'), 'utf8'),
  );
  for (const id of profile.eager.skills)
    if (!ids.has(id)) issues.push({ kind: 'perfil-referencia-skill-inexistente', id });
  const trig = checkTriggers(triggers, [...ids]);
  for (const p of trig.invalidPatterns) issues.push({ kind: 'regex-invalida', ...p });
  for (const id of trig.unrouted) issues.push({ kind: 'skill-sem-roteamento', id });
  const prompts = listTracked(repoRoot, ['.agents/prompts/']);
  const scanned = listTracked(repoRoot, [
    '.agents/prompts/',
    '.agents/skills/',
    '.claude/skills/',
    '.agents/context-profiles/',
  ]);
  let refs = 0;
  for (const f of scanned) {
    const text = readText(repoRoot, f);
    if (text == null) continue;
    for (const ref of findSkillRefs(text)) {
      refs += 1;
      if (
        !existsSync(join(repoRoot, '.agents/skills', ref)) &&
        !existsSync(join(repoRoot, '.claude/skills', ref))
      ) {
        issues.push({ kind: 'referencia-quebrada', file: f, ref });
      }
    }
  }
  return {
    skills: skills.length,
    prompts: prompts.filter((p) => p.endsWith('.md')).length,
    referencesChecked: refs,
    onlyCatchAll: trig.onlyCatchAll.length,
    issues,
  };
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const r = validate(root);
  const byKind = {};
  for (const i of r.issues) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
  console.log(
    JSON.stringify(
      {
        check: 'catalog-references',
        mode: 'advisory',
        ...r,
        issues: undefined,
        issueCount: r.issues.length,
        byKind,
        sample: r.issues.slice(0, 25),
      },
      null,
      2,
    ),
  );
  process.exit(r.issues.length > 0 && argv.includes('--strict') ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));

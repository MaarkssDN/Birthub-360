// ONDA-046 — leitura read-only do catálogo de skills (.agents/skills + .claude/skills).
// Nenhuma função daqui escreve em disco. Usada por check-skill-budget e validate-catalog-references.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SKILL_ROOTS = ['.agents/skills', '.claude/skills'];

/** Extrai `name` e `description` do frontmatter YAML (suporta aspas, texto simples e `>-`/`|`). */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return { name: null, description: '' };
  const lines = m[1].split(/\r?\n/);
  const out = { name: null, description: '' };
  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value === '' || /^[>|][+-]?$/.test(value)) {
      const parts = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      value = parts.join(' ');
    } else if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    }
    out[kv[1]] = value;
  }
  return out;
}

/** Lista skills de uma raiz. `id` = nome do diretório. */
export function readSkillRoot(repoRoot, root) {
  const abs = join(repoRoot, root);
  if (!existsSync(abs)) return [];
  const skills = [];
  for (const entry of readdirSync(abs).sort()) {
    const dir = join(abs, entry);
    if (!statSync(dir).isDirectory()) continue;
    const file = join(dir, 'SKILL.md');
    if (!existsSync(file)) continue;
    const fm = parseFrontmatter(readFileSync(file, 'utf8'));
    skills.push({
      id: entry,
      root,
      file: `${root}/${entry}/SKILL.md`,
      name: fm.name ?? entry,
      description: fm.description,
    });
  }
  return skills;
}

/** União deduplicada por id (.agents/skills tem precedência). */
export function readCatalog(repoRoot) {
  const byId = new Map();
  const perRoot = {};
  for (const root of SKILL_ROOTS) {
    const list = readSkillRoot(repoRoot, root);
    perRoot[root] = list.length;
    for (const s of list) if (!byId.has(s.id)) byId.set(s.id, s);
  }
  return { skills: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)), perRoot };
}

/** Texto que um harness carrega eagerly por skill: nome + descrição. */
export function eagerLine(skill) {
  return `- ${skill.id}: ${skill.description}`;
}

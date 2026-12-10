// ONDA-046 — enumeração read-only de arquivos de texto rastreados pelo git.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TEXT_EXT = /\.(md|mdx|json|jsonc|mjs|cjs|js|ts|tsx|yml|yaml|txt|sh|ps1|toml)$/i;

export function listTracked(repoRoot, prefixes) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: repoRoot,
    maxBuffer: 256 * 1024 * 1024,
  }).toString('utf8');
  return out
    .split('\0')
    .filter((f) => f && TEXT_EXT.test(f) && prefixes.some((p) => f === p || f.startsWith(p)));
}

export function readText(repoRoot, rel) {
  try {
    return readFileSync(join(repoRoot, rel), 'utf8');
  } catch {
    return null;
  }
}

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// DEM-20261211-009 (b) — `requireRole` (src/shared/middlewares/requireRole.ts) é o único middleware
// de autorização por papel das rotas. `enforceRole`/`enforceAdminOnly`/... de
// `src/lib/auth/rbac/enforcer.ts` continuam exportados (arquivo do domínio de auth, ver handoff
// 97→96 no PR), mas nenhuma rota pode voltar a usá-los: dois middlewares com envelopes 403
// diferentes foi exatamente a divergência que esta demanda fechou.

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SRC = path.join(ROOT, 'src');
const ALLOWED = new Set([path.join('src', 'lib', 'auth', 'rbac', 'enforcer.ts')]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

describe('RBAC — um único middleware de papel nas rotas', () => {
  it('nenhum arquivo de src/ importa o enforcer de rbac (usar requireRole)', () => {
    const offenders = walk(SRC)
      .filter((file) => !ALLOWED.has(path.relative(ROOT, file)))
      .filter((file) => /lib\/auth\/rbac\/enforcer(\.js)?['"]/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));

    expect(offenders).toEqual([]);
  });
});

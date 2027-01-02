import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { BYPASS_RLS_ALLOWED_MODELS } from '../../../src/lib/prisma-interceptors.js';

/**
 * DEM-20261211-006(b) — inventário estático dos usos de `requestContext.run({ bypassRls: true }, …)`
 * que tocam `Lead` ou `AILog` (únicos models "de negócio" na allowlist de bypass em produção,
 * BYPASS_RLS_ALLOWED_MODELS). Congela o conjunto atual de chamadores: um uso NOVO de bypass sobre
 * Lead/AILog quebra este teste (exige decisão do 13/Nilo + 09), e quando um chamador for migrado
 * para escopo de tenant (Organization via bypass + `requestContext.run({ tenantId })` por org) o
 * teste obriga a remover a entrada daqui — e, zerada a lista, a tirar o model da allowlist.
 *
 * Classificação (evidência: leitura de cada callsite em 2026-12-11):
 *  - Lead  → descoberta cross-tenant de leads/organizações por jobs agendados. SUBSTITUÍVEL por
 *            listar `Organization` (já na allowlist) e escopar `Lead` por tenant. Handoff aberto
 *            para os donos dos workers (ver .agents/handoffs/onda-dem-20261211/).
 *  - AILog → `aggregate(_sum.cost)` da PLATAFORMA inteira (orçamento global de IA, AI-011): devolve
 *            um único número, nunca linha nem organizationId; NÃO substituível por escopo de tenant
 *            (a pergunta é cross-tenant por definição). Mantido, com este teste como trava.
 */
// Atualizado em 2027-01-01 (sucessor do PR #780 sobre a main viva): autoAnonymizeDisqualified
// (#783), landingLeadRetention (#781) e followUp já leem Lead por tenant, sem bypass — restam 2.
const EXPECTED_LEAD_BYPASS_CALLERS = [
  'src/features/commercial-intelligence/jobs/forecastSnapshotWeekly.worker.ts',
  'src/features/crm/jobs/weeklyPdfReport.worker.ts',
];
const EXPECTED_AILOG_BYPASS_CALLERS = ['src/lib/ai/budget.ts', 'src/lib/ai/turboSearch.ts'];

function globSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : globSourceFiles(full);
    return /\.(ts|tsx)$/.test(e.name) ? [full] : [];
  });
}

/** Corpo do callback/args de cada `requestContext.run({ bypassRls: true }, …)`, com parênteses balanceados. */
function bypassBlocks(source: string): string[] {
  const blocks: string[] = [];
  const re = /requestContext\.run\(\s*\{\s*bypassRls:\s*true\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    let depth = 1;
    let i = source.indexOf('(', m.index) + 1;
    const start = i;
    for (; i < source.length && depth > 0; i += 1) {
      if (source[i] === '(') depth += 1;
      else if (source[i] === ')') depth -= 1;
    }
    blocks.push(source.slice(start, i));
  }
  return blocks;
}

function callersTouching(modelAccess: RegExp): string[] {
  const root = process.cwd();
  return globSourceFiles(join(root, 'src'))
    .filter((f) => !f.includes('__tests__') && !f.endsWith('.test.ts'))
    .filter((f) => bypassBlocks(readFileSync(f, 'utf8')).some((b) => modelAccess.test(b)))
    .map((f) => f.slice(root.length + 1).replaceAll('\\', '/'))
    .sort();
}

describe('inventário de bypass de RLS sobre Lead/AILog (DEM-20261211-006b)', () => {
  it('Lead: somente os 2 jobs agendados catalogados usam bypass sobre Lead', () => {
    expect(callersTouching(/\bprisma\.lead\./)).toEqual(EXPECTED_LEAD_BYPASS_CALLERS);
  });

  it('AILog: somente o orçamento global de IA usa bypass, e só com aggregate', () => {
    expect(callersTouching(/\bprisma\.aILog\./)).toEqual(EXPECTED_AILOG_BYPASS_CALLERS);
    for (const file of EXPECTED_AILOG_BYPASS_CALLERS) {
      const blocks = bypassBlocks(readFileSync(join(process.cwd(), file), 'utf8')).filter((b) =>
        /\bprisma\.aILog\./.test(b),
      );
      for (const block of blocks) {
        expect(block, `${file}: bypass sobre AILog só pode ser aggregate`).toMatch(
          /prisma\.aILog\.aggregate\(/,
        );
        expect(block).not.toMatch(/prisma\.aILog\.(findMany|findFirst|findUnique|groupBy|create|update|delete)/);
      }
    }
  });

  it('a allowlist de produção só mantém Lead/AILog enquanto houver chamador catalogado', () => {
    // Quando EXPECTED_* ficar vazio, o model DEVE sair de BYPASS_RLS_ALLOWED_MODELS.
    expect(BYPASS_RLS_ALLOWED_MODELS.includes('Lead')).toBe(EXPECTED_LEAD_BYPASS_CALLERS.length > 0);
    expect(BYPASS_RLS_ALLOWED_MODELS.includes('AILog')).toBe(EXPECTED_AILOG_BYPASS_CALLERS.length > 0);
  });
});

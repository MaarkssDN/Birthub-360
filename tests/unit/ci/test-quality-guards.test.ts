// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guardas estáticos de qualidade de testes (AUDIT-TESTES-20261215).
 *
 * Congelam as correções das frentes FIX-CI-GATES-20261215/FIX-QUALIDADE para
 * não regredirem em silêncio: placeholder tautológico, sleep fixo no E2E,
 * `.only` esquecido e skip incondicional novo. Skip condicional por
 * infraestrutura (describe.skipIf, suíte de container) não é alvo; o único
 * skip incondicional tolerado é o documentado de proposalVersioning
 * (infraestrutura de conexão perde a escrita — ver comentário no arquivo).
 * Ampliar a lista exige justificativa registrada, nunca só "ficar verde".
 */
const SELF = 'tests/unit/ci/test-quality-guards.test.ts';
const ALLOWED_UNCONDITIONAL_SKIPS = ['tests/integration/proposalVersioning.test.ts'];

async function collectTestFiles(): Promise<string[]> {
  const roots = ['tests', 'src'];
  const files: string[] = [];
  for (const root of roots) {
    const entries = await readdir(path.resolve(process.cwd(), root), { recursive: true });
    for (const entry of entries) {
      if (/\.(test|spec)\.(ts|tsx)$/.test(entry)) {
        files.push(`${root}/${entry.split(path.sep).join('/')}`);
      }
    }
  }
  return files.filter((file) => file !== SELF).sort();
}

// Varredura única compartilhada pelos 4 guardas (ler ~1.300 arquivos por
// teste seria desperdício e vetor de timeout sob contenção do lote).
let scanCache: Promise<Array<{ file: string; content: string }>> | undefined;
function scanTestFiles(): Promise<Array<{ file: string; content: string }>> {
  scanCache ??= (async () => {
    const files = await collectTestFiles();
    return Promise.all(
      files.map(async (file) => ({
        file,
        content: await readFile(path.resolve(process.cwd(), file), 'utf8'),
      })),
    );
  })();
  return scanCache;
}

async function findOffenders(pattern: RegExp, onlyUnder?: string): Promise<string[]> {
  const scanned = await scanTestFiles();
  return scanned
    .filter(({ file }) => !onlyUnder || file.startsWith(onlyUnder))
    .filter(({ content }) => pattern.test(content))
    .map(({ file }) => file);
}

describe('guardas de qualidade de testes', () => {
  it('nenhum placeholder tautológico expect(true).toBe(true)', async () => {
    const pattern = new RegExp(['expect', '\\(true\\)\\.toBe\\(true\\)'].join(''));
    expect(await findOffenders(pattern)).toEqual([]);
  });

  it('nenhum waitForTimeout fixo no E2E (usar waitForUiSettled)', async () => {
    const pattern = new RegExp(['\\.waitFor', 'Timeout\\s*\\('].join(''));
    expect(await findOffenders(pattern, 'tests/e2e/')).toEqual([]);
  });

  it('nenhum .only esquecido em teste', async () => {
    const pattern = /\b(it|test|describe)\.only\s*\(/;
    expect(await findOffenders(pattern)).toEqual([]);
  });

  it('skip incondicional restrito à lista documentada', async () => {
    const pattern = /\b(it|test)\.skip\s*\(/;
    const offenders = await findOffenders(pattern);
    expect(offenders).toEqual(ALLOWED_UNCONDITIONAL_SKIPS);
  });
});

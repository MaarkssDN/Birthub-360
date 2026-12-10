/**
 * Schemathesis ST101 (PR #567): POST /agent/ecosystem/office/generate → "ExcelJS.Workbook is not a
 * constructor". `exceljs` é CommonJS: em Node ESM, `import * as ExcelJS` não expõe `Workbook`
 * (só `default`). Este teste roda o código REAL num processo Node ESM (tsx), sem mock do exceljs.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../../..');

describe('exceljs em Node ESM real', () => {
  it('universalOfficeDocsTool gera o .xlsx real (Workbook é construtor)', () => {
    const out = execFileSync(
      'npx',
      ['tsx', path.join(__dirname, 'fixtures/officeDocsExcelSmoke.mts')],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 120_000,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/smoke',
        },
      },
    );
    const line = out.split('\n').find((l) => l.startsWith('RESULT:'));
    expect(line, out).toBeDefined();
    const result = JSON.parse((line as string).slice('RESULT:'.length));
    expect(result.details).toBeUndefined();
    expect(result.success).toBe(true);
    expect(result.bytes).toBeGreaterThan(0);
  }, 150_000);

  it.each([
    'src/features/intelligence/tools/universalOfficeDocsTool.ts',
    'src/features/intelligence/routes/universalEcosystem.routes.ts',
  ])('%s usa import default do exceljs (CJS), nunca namespace', (file) => {
    const src = readFileSync(path.join(root, file), 'utf8');
    expect(src).toMatch(/import ExcelJS from 'exceljs';/);
    expect(src).not.toMatch(/import \* as ExcelJS/);
  });
});

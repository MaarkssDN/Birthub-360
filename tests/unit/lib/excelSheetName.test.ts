import { readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { toSafeSheetName } from '../../../src/lib/excelSheetName.js';

// Título exato que o Schemathesis usou no run da main (job 149519151956) e que virou 500.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const FUZZ_TITLE = 'Ligacao: ±Á򫁟򄼖';

describe('toSafeSheetName', () => {
  it('controle negativo: o título cru do fuzz faz o ExcelJS lançar', () => {
    const wb = new ExcelJS.Workbook();
    expect(() => wb.addWorksheet(FUZZ_TITLE.slice(0, 31))).toThrow(/cannot include/);
  });

  it.each([
    FUZZ_TITLE,
    'a*b?c:d/e\\f[g]h',
    "'Relatório'",
    "''''",
    'History',
    'HISTORY',
    '',
    '   ',
    '\u0000\u0007\u001f',
    '\ud800 surrogate solto',
    '😀'.repeat(40),
    'x'.repeat(100),
  ])('%j vira um nome que o ExcelJS aceita e que gera .xlsx', async (raw) => {
    const name = toSafeSheetName(raw);
    expect(name.length).toBeGreaterThan(0);
    expect(Array.from(name).length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[*?:/\\[\]]/);
    expect(name).not.toMatch(/^'|'$/);
    expect(name).not.toMatch(LONE_SURROGATE);

    const wb = new ExcelJS.Workbook();
    wb.addWorksheet(name).addRow(['ok']);
    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(0);
  });

  it('preserva nomes já válidos', () => {
    expect(toSafeSheetName('Pipeline Q4 2026')).toBe('Pipeline Q4 2026');
    expect(toSafeSheetName('Ligação: contatos')).toBe('Ligação contatos');
  });

  it('usa o fallback para vazio e para "History"', () => {
    expect(toSafeSheetName('')).toBe('Dados');
    expect(toSafeSheetName(undefined)).toBe('Dados');
    expect(toSafeSheetName('history', 'Planilha')).toBe('Planilha');
  });

  it('corta por code point sem partir emoji', () => {
    const name = toSafeSheetName('😀'.repeat(40));
    expect(Array.from(name)).toHaveLength(31);
    expect(name).not.toMatch(LONE_SURROGATE);
  });
});

describe('call sites de geração Office usam o nome de aba saneado', () => {
  const root = path.resolve(__dirname, '../../..');
  it.each([
    'src/features/intelligence/tools/universalOfficeDocsTool.ts',
    'src/features/intelligence/routes/universalEcosystem.routes.ts',
  ])('%s passa o título por toSafeSheetName antes do addWorksheet', (file) => {
    const src = readFileSync(path.join(root, file), 'utf8');
    const calls = src.match(/addWorksheet\([^)]*\)/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toMatch(/^addWorksheet\(toSafeSheetName\(/);
  });
});

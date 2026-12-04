import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// ONDA-022/P1-03 item 5 — testes do spool incremental em disco que substituiu o acúmulo de
// todas as linhas em memória na extração Bitrix. Usa filesystem real em tmpdir (mesmo padrão
// de extractionFiles.test.ts): o comportamento sob teste É a persistência/leitura em disco.
const TMP_ROOT = path.join(os.tmpdir(), `bitrix-extraction-spool-test-${Date.now()}`);
process.env.BITRIX_EXTRACTION_STORAGE_DIR = TMP_ROOT;

const ORG = 'org-spool-test';
const RUN = 'run-spool-test';

afterAll(async () => {
  await fs.rm(TMP_ROOT, { recursive: true, force: true });
});

describe('extractionSpool — escrita incremental JSONL', () => {
  // O primeiro teste paga o custo do import dinâmico (env.ts → prisma client) — sob contenção
  // de CPU do worktree isso já passou de 15s uma vez; timeout explícito evita flake ambiental.
  it('append grava uma linha JSON por registro e close devolve rowCount real', {
    timeout: 60000,
  }, async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'lead');
    await spool.append([{ ID: '1', NAME: 'Ana' }]);
    await spool.append([
      { ID: '2', NAME: 'Bia' },
      { ID: '3', NAME: 'Caio' },
    ]);
    const meta = await spool.close();

    expect(meta.rowCount).toBe(3);
    expect(meta.spoolPath.endsWith(path.join('spool', 'lead.jsonl'))).toBe(true);

    const raw = await fs.readFile(meta.spoolPath, 'utf8');
    const lines = raw.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0])).toEqual({ ID: '1', NAME: 'Ana' });
  });

  it('iterateSpoolRows lê registros sem carregar o arquivo inteiro (linhas grandes)', async () => {
    const { openEntitySpoolWriter, iterateSpoolRows } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'deal');
    const bigRows = Array.from({ length: 50 }, (_, i) => ({
      ID: String(i),
      DESC: 'x'.repeat(2_000),
    }));
    await spool.append(bigRows);
    const { spoolPath } = await spool.close();

    const seen: string[] = [];
    for await (const row of iterateSpoolRows(spoolPath)) {
      seen.push(String(row.ID));
    }
    expect(seen).toHaveLength(50);
    expect(seen[0]).toBe('0');
    expect(seen[49]).toBe('49');
  });

  it('discard remove o spool parcial — cancelamento/falha não deixa arquivo órfão', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'activity');
    await spool.append([{ ID: '1' }]);
    await spool.discard();
    const partialPath = path.join(TMP_ROOT, ORG, RUN, 'spool', 'activity.jsonl');
    await expect(fs.stat(partialPath)).rejects.toThrow();
  });
});

describe('extractionSpool — geração de arquivos finais em streaming', () => {
  it('writeCsvFromSpool produz CSV equivalente ao toCsv (delimitador ;, BOM, escape)', async () => {
    const { openEntitySpoolWriter, writeCsvFromSpool } = await import('../extractionSpool.js');
    const { toCsv, readExtractionFile } = await import('../extractionFiles.js');
    const rows = [
      { NOME: 'João', VALOR: '10,50', FORMULA: '=1+1' },
      { NOME: 'Maria;Silva', VALOR: null, EXTRA: 'linha\nquebra' },
    ];
    const spool = await openEntitySpoolWriter(ORG, RUN, 'lead');
    await spool.append(rows);
    const { spoolPath } = await spool.close();

    const { sizeBytes } = await writeCsvFromSpool(ORG, RUN, 'lead', spoolPath);
    expect(sizeBytes).toBeGreaterThan(0);

    const csvBuffer = await readExtractionFile(ORG, RUN, 'lead.csv');
    expect(csvBuffer).not.toBeNull();
    const csv = csvBuffer!.toString('utf8');
    // Mesmas garantias de toCsv: BOM, cabeçalho com ;, escape RFC4180, neutralização de fórmula.
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('NOME;VALOR;FORMULA;EXTRA');
    expect(csv).toContain('"\'=1+1"');
    expect(csv).toContain('"Maria;Silva"');

    // Equivalência funcional com a geração antiga (toCsv sobre as mesmas linhas).
    const expected = toCsv(rows);
    expect(csv).toBe(expected);
  });

  it('writeJsonFromSpools gera JSON consolidado válido com metadados por entidade', async () => {
    const { openEntitySpoolWriter, writeJsonFromSpools } = await import('../extractionSpool.js');
    const { readExtractionFile } = await import('../extractionFiles.js');

    const spoolA = await openEntitySpoolWriter(ORG, RUN, 'lead');
    await spoolA.append([{ ID: '1' }, { ID: '2' }]);
    const metaA = await spoolA.close();
    const spoolB = await openEntitySpoolWriter(ORG, RUN, 'deal');
    await spoolB.append([{ ID: '10' }]);
    const metaB = await spoolB.close();

    const datasets = [
      { entity: 'lead', label: 'Leads', rowCount: metaA.rowCount, spoolPath: metaA.spoolPath },
      { entity: 'deal', label: 'Negócios', rowCount: metaB.rowCount, spoolPath: metaB.spoolPath },
    ];
    await writeJsonFromSpools(ORG, RUN, '2026-11-28T00:00:00.000Z', datasets);

    const buffer = await readExtractionFile(ORG, RUN, 'extraction.json');
    expect(buffer).not.toBeNull();
    const parsed = JSON.parse(buffer!.toString('utf8'));
    expect(parsed.entities).toEqual([
      { entity: 'lead', label: 'Leads', count: 2 },
      { entity: 'deal', label: 'Negócios', count: 1 },
    ]);
    expect(parsed.data.lead).toHaveLength(2);
    expect(parsed.data.deal).toHaveLength(1);
  });

  it('buildXlsxWorkbookFromSpools gera workbook legível com uma aba por entidade', async () => {
    const ExcelJS = await import('exceljs');
    const { openEntitySpoolWriter, buildXlsxWorkbookFromSpools } = await import(
      '../extractionSpool.js'
    );
    const spool = await openEntitySpoolWriter(ORG, RUN, 'lead');
    await spool.append([{ ID: '1', NAME: 'Ana' }]);
    const { spoolPath, rowCount } = await spool.close();

    const buffer = await buildXlsxWorkbookFromSpools([
      { entity: 'lead', label: 'Leads', rowCount, spoolPath },
    ]);
    expect(buffer.length).toBeGreaterThan(0);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    expect(workbook.worksheets).toHaveLength(1);
    expect(workbook.worksheets[0].name).toBe('Leads');
    const row = workbook.worksheets[0].getRow(2);
    expect(row.getCell(1).value).toBe('1');
    expect(row.getCell(2).value).toBe('Ana');
  });

  it('deleteExtractionSpool remove o diretório intermediário inteiro', async () => {
    const { openEntitySpoolWriter, deleteExtractionSpool } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'user');
    await spool.append([{ ID: '7' }]);
    await spool.close();

    await deleteExtractionSpool(ORG, RUN);
    const spoolDir = path.join(TMP_ROOT, ORG, RUN, 'spool');
    await expect(fs.stat(spoolDir)).rejects.toThrow();
  });
});

describe('extractionSpool — caminhos de falha e bordas (Onda S1)', () => {
  const ORG2 = 'org-spool-edge';
  const RUN2 = 'run-spool-edge';

  it('append após close lança erro e close é idempotente (sem perder rowCount)', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG2, RUN2, 'lead');
    await spool.append([]);
    await spool.append([{ ID: '1' }]);
    const first = await spool.close();
    const second = await spool.close();
    expect(second).toEqual(first);
    expect(first.rowCount).toBe(1);
    await expect(spool.append([{ ID: '2' }])).rejects.toThrow(/já foi fechado/);
  });

  it('iterateSpoolRows pula linha corrompida e lê cauda sem newline final', async () => {
    const { iterateSpoolRows } = await import('../extractionSpool.js');
    const dir = path.join(TMP_ROOT, 'raw');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'corrompido.jsonl');
    await fs.writeFile(file, '{"ID":"1"}\n{quebrado\n\n{"ID":"3"}');
    const rows: Record<string, unknown>[] = [];
    for await (const row of iterateSpoolRows(file)) rows.push(row);
    expect(rows).toEqual([{ ID: '1' }, { ID: '3' }]);

    await fs.writeFile(file, '{"ID":"1"}\n{cauda quebrada');
    const tail: Record<string, unknown>[] = [];
    for await (const row of iterateSpoolRows(file)) tail.push(row);
    expect(tail).toEqual([{ ID: '1' }]);
  });

  it('discard após close também remove o arquivo; entidade vazia gera CSV só com BOM', async () => {
    const { openEntitySpoolWriter, writeCsvFromSpool } = await import('../extractionSpool.js');
    const empty = await openEntitySpoolWriter(ORG2, RUN2, 'vazia');
    const meta = await empty.close();
    const { sizeBytes } = await writeCsvFromSpool(ORG2, RUN2, 'vazia', meta.spoolPath);
    expect(sizeBytes).toBe(3);

    const spool = await openEntitySpoolWriter(ORG2, RUN2, 'descartada');
    const closed = await spool.close();
    await spool.discard();
    await expect(fs.stat(closed.spoolPath)).rejects.toThrow();
  });

  it('CSV e JSON com mais linhas que o lote fazem flush parcial sem perder registros', async () => {
    const { openEntitySpoolWriter, writeCsvFromSpool, writeJsonFromSpools } = await import(
      '../extractionSpool.js'
    );
    const spool = await openEntitySpoolWriter(ORG2, RUN2, 'grande');
    const rows = Array.from({ length: 5_001 }, (_, i) => ({ ID: String(i) }));
    await spool.append(rows);
    const meta = await spool.close();

    await writeCsvFromSpool(ORG2, RUN2, 'grande', meta.spoolPath);
    const csv = await fs.readFile(path.join(TMP_ROOT, ORG2, RUN2, 'grande.csv'), 'utf8');
    expect(csv.split('\r\n')).toHaveLength(5_002);

    await writeJsonFromSpools(ORG2, RUN2, '2026-12-04T00:00:00.000Z', [
      { entity: 'grande', label: 'Grande', rowCount: meta.rowCount, spoolPath: meta.spoolPath },
    ]);
    const json = JSON.parse(
      await fs.readFile(path.join(TMP_ROOT, ORG2, RUN2, 'extraction.json'), 'utf8'),
    );
    expect(json.data.grande).toHaveLength(5_001);
  });

  it('XLSX: entidade vazia vira aba de aviso, fórmulas/objetos são neutralizados, sem datasets vira "Sem dados"', async () => {
    const ExcelJS = await import('exceljs');
    const { openEntitySpoolWriter, buildXlsxWorkbookFromSpools } = await import(
      '../extractionSpool.js'
    );
    const empty = await (await openEntitySpoolWriter(ORG2, RUN2, 'x1')).close();
    const full = await openEntitySpoolWriter(ORG2, RUN2, 'x2');
    await full.append([
      { A: '=1+1', B: 7, C: true, D: null, E: { k: 'v' }, F: ['=x'], G: 'texto' },
    ]);
    const fullMeta = await full.close();

    const buffer = await buildXlsxWorkbookFromSpools([
      { entity: 'x1', label: 'Vazia', rowCount: 0, spoolPath: empty.spoolPath },
      { entity: 'x2', label: 'Cheia', rowCount: 1, spoolPath: fullMeta.spoolPath },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(String(wb.getWorksheet('Vazia')?.getRow(1).getCell(1).value)).toMatch(/Nenhum registro/);
    const row = wb.getWorksheet('Cheia')?.getRow(2);
    expect(row?.getCell(1).value).toBe("'=1+1");
    expect(row?.getCell(2).value).toBe(7);
    expect(row?.getCell(3).value).toBe(true);
    expect(row?.getCell(5).value).toBe('{"k":"v"}');
    expect(row?.getCell(6).value).toBe('["=x"]');

    const none = new ExcelJS.Workbook();
    await none.xlsx.load(await buildXlsxWorkbookFromSpools([]));
    expect(none.worksheets.map((w) => w.name)).toEqual(['Sem dados']);
  });
});

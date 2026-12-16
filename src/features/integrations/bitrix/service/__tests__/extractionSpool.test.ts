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

  it('retomada append preserva o segmento anterior e soma rowCount sem duplicar', async () => {
    const { openEntitySpoolWriter, iterateSpoolRows } = await import('../extractionSpool.js');
    const first = await openEntitySpoolWriter(ORG, RUN, 'company');
    await first.append([{ ID: '1' }, { ID: '2' }]);
    await first.close();

    const resumed = await openEntitySpoolWriter(ORG, RUN, 'company', {
      append: true,
      initialRowCount: 2,
    });
    await resumed.append([{ ID: '3' }]);
    const meta = await resumed.close();

    expect(meta.rowCount).toBe(3);
    const ids: string[] = [];
    for await (const row of iterateSpoolRows(meta.spoolPath)) ids.push(String(row.ID));
    expect(ids).toEqual(['1', '2', '3']);
  });

  it('inspectEntitySpool conta linhas válidas e reporta ausência sem lançar', async () => {
    const { inspectEntitySpool } = await import('../extractionSpool.js');
    const present = await inspectEntitySpool(ORG, RUN, 'company');
    expect(present.exists).toBe(true);
    expect(present.rowCount).toBe(3);
    const absent = await inspectEntitySpool(ORG, RUN, 'entidade-inexistente');
    expect(absent.exists).toBe(false);
    expect(absent.rowCount).toBe(0);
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

  it('writeXlsxFromSpools gera workbook legível em streaming, uma aba por entidade', async () => {
    const ExcelJS = await import('exceljs');
    const { openEntitySpoolWriter, writeXlsxFromSpools } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'lead');
    await spool.append([{ ID: '1', NAME: 'Ana' }]);
    const { spoolPath, rowCount } = await spool.close();

    const { sizeBytes } = await writeXlsxFromSpools(ORG, RUN, 'extraction.xlsx', [
      { entity: 'lead', label: 'Leads', rowCount, spoolPath },
    ]);
    expect(sizeBytes).toBeGreaterThan(0);
    const { readExtractionFile } = await import('../extractionFiles.js');
    const buffer = await readExtractionFile(ORG, RUN, 'extraction.xlsx');
    expect(buffer).not.toBeNull();

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer!);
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

  it('truncateEntitySpool mantém só as primeiras linhas válidas', async () => {
    const { openEntitySpoolWriter, truncateEntitySpool, inspectEntitySpool, iterateSpoolRows } =
      await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'deal');
    await spool.append([{ ID: '1' }, { ID: '2' }, { ID: '3' }, { ID: '4' }]);
    const { spoolPath } = await spool.close();
    await truncateEntitySpool(ORG, RUN, 'deal', 2);
    const info = await inspectEntitySpool(ORG, RUN, 'deal');
    expect(info.rowCount).toBe(2);
    const ids: string[] = [];
    for await (const row of iterateSpoolRows(spoolPath)) ids.push(String(row.ID));
    expect(ids).toEqual(['1', '2']);
  });
});

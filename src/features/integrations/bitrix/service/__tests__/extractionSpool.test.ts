import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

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

  it('close faz sync 1× antes de fechar, sem mudar rowCount nem conteúdo', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    // Espiona o protótipo de FileHandle (mesma classe do handle interno do writer).
    // mkdtemp (nome aleatório, 0700) em vez de caminho previsível no tmpdir — CodeQL
    // js/insecure-temporary-file.
    const probeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bitrix-spool-sync-probe-'));
    const probe = await fs.open(path.join(probeDir, 'sync-probe.tmp'), 'w');
    const proto = Object.getPrototypeOf(probe) as { sync: () => Promise<void> };
    await probe.close();
    await fs.rm(probeDir, { recursive: true, force: true });
    const syncSpy = vi.spyOn(proto, 'sync');
    try {
      const spool = await openEntitySpoolWriter(ORG, RUN, 'sync-close');
      await spool.append([{ ID: '1' }, { ID: '2' }]);
      expect(syncSpy).not.toHaveBeenCalled();
      const meta = await spool.close();
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(meta.rowCount).toBe(2);
      const raw = await fs.readFile(meta.spoolPath, 'utf8');
      expect(raw.trim().split('\n')).toHaveLength(2);
      // Segundo close é idempotente: sem novo sync, mesma contagem.
      const again = await spool.close();
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(again.rowCount).toBe(2);
    } finally {
      syncSpy.mockRestore();
    }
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

  it('discard que falha ao remover loga org/run/entidade e não lança (PII residual visível)', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const { logger } = await import('../../../../../lib/logger.js');
    vi.mocked(logger.error).mockClear();
    const spool = await openEntitySpoolWriter(ORG, RUN, 'contact');
    await spool.append([{ ID: '1' }]);
    // Troca o arquivo por diretório: fs.rm sem recursive falha, como permissão/FS falharia.
    const spoolPath = path.join(TMP_ROOT, ORG, RUN, 'spool', 'contact.jsonl');
    await fs.rm(spoolPath, { force: true });
    await fs.mkdir(spoolPath);
    await expect(spool.discard()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, runId: RUN, entity: 'contact' }),
      expect.stringContaining('PII residual'),
    );
    await fs.rm(spoolPath, { recursive: true, force: true });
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

describe('extractionSpool — truncateSpoolExcess (retomada sem duplicar)', () => {
  it('trunca linhas além do cursor persistido e mantém as anteriores', async () => {
    const { openEntitySpoolWriter, truncateSpoolExcess, inspectEntitySpool, iterateSpoolRows } =
      await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter(ORG, RUN, 'company');
    await spool.append([{ ID: '1' }, { ID: '2' }, { ID: '3' }]);
    const { spoolPath } = await spool.close();

    const info = await inspectEntitySpool(ORG, RUN, 'company');
    const rowCount = await truncateSpoolExcess(ORG, RUN, 'company', info, 2);
    expect(rowCount).toBe(2);
    const ids: string[] = [];
    for await (const row of iterateSpoolRows(spoolPath)) ids.push(String(row.ID));
    expect(ids).toEqual(['1', '2']);
  });

  it('sem excesso não altera o spool', async () => {
    const { truncateSpoolExcess } = await import('../extractionSpool.js');
    await expect(
      truncateSpoolExcess(ORG, RUN, 'company', { exists: true, rowCount: 2 }, 2),
    ).resolves.toBe(2);
    await expect(
      truncateSpoolExcess(ORG, RUN, 'company', { exists: false, rowCount: 0 }, 0),
    ).resolves.toBe(0);
  });
});

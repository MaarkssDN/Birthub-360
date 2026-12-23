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
    const probe = await fs.open(path.join(TMP_ROOT, 'sync-probe.tmp'), 'w');
    const proto = Object.getPrototypeOf(probe) as { sync: () => Promise<void> };
    await probe.close();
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
    expect(absent.errorCode).toBeUndefined();
  });

  it('inspectEntitySpool: ENOENT é silencioso, outro erro loga causa sem PII e expõe errorCode', async () => {
    const { inspectEntitySpool } = await import('../extractionSpool.js');
    const { logger } = await import('../../../../../lib/logger.js');
    vi.mocked(logger.warn).mockClear();

    const absent = await inspectEntitySpool(ORG, RUN, 'entidade-inexistente');
    expect(absent.exists).toBe(false);
    expect(absent.errorCode).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();

    // Diretório no lugar do arquivo: open 'r' falha com EISDIR (mesmo ramo de
    // permissão/IO — qualquer código != ENOENT), sem depender de uid/umask.
    const spoolPath = path.join(TMP_ROOT, ORG, RUN, 'spool', 'inspect-erro.jsonl');
    await fs.mkdir(spoolPath, { recursive: true });
    try {
      const broken = await inspectEntitySpool(ORG, RUN, 'inspect-erro');
      expect(broken.exists).toBe(false);
      expect(broken.rowCount).toBe(0);
      expect(broken.errorCode).toBe('EISDIR');
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        { organizationId: ORG, runId: RUN, entity: 'inspect-erro', errorCode: 'EISDIR' },
        expect.stringContaining('inspecionar spool'),
      );
    } finally {
      await fs.rm(spoolPath, { recursive: true, force: true });
    }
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
    // Sucesso não deixa temp para trás (nem legado, nem com sufixo único).
    const entries = await fs.readdir(path.dirname(spoolPath));
    expect(entries.filter((e) => e.includes('.truncate-tmp'))).toEqual([]);
  });

  it('truncate usa temp único: nome fixo legado ocupado não colide nem é tocado', async () => {
    const { openEntitySpoolWriter, truncateEntitySpool, inspectEntitySpool } = await import(
      '../extractionSpool.js'
    );
    const spool = await openEntitySpoolWriter(ORG, RUN, 'deal');
    await spool.append([{ ID: '1' }, { ID: '2' }, { ID: '3' }]);
    const { spoolPath } = await spool.close();
    // Diretório no nome fixo antigo: com temp fixo, o open 'w' falharia (EISDIR).
    const legacyTmp = `${spoolPath}.truncate-tmp`;
    await fs.mkdir(legacyTmp);
    try {
      await truncateEntitySpool(ORG, RUN, 'deal', 1);
      const info = await inspectEntitySpool(ORG, RUN, 'deal');
      expect(info.rowCount).toBe(1);
      // Legado intacto; nenhum temp com sufixo único restou.
      expect((await fs.stat(legacyTmp)).isDirectory()).toBe(true);
      const entries = await fs.readdir(path.dirname(spoolPath));
      expect(entries.filter((e) => e.includes('.truncate-tmp-'))).toEqual([]);
    } finally {
      await fs.rm(legacyTmp, { recursive: true, force: true });
    }
  });

  it('truncate que falha limpa o temp e propaga o erro (sem PII residual)', async () => {
    const { truncateEntitySpool } = await import('../extractionSpool.js');
    const spoolDir = path.join(TMP_ROOT, ORG, RUN, 'spool');
    // Entidade sem spool: iterateSpoolRows lança ENOENT depois de abrir o temp.
    await expect(truncateEntitySpool(ORG, RUN, 'truncate-erro', 1)).rejects.toThrow();
    const entries = await fs.readdir(spoolDir);
    expect(entries.filter((e) => e.startsWith('truncate-erro'))).toEqual([]);
  });
});

describe('extractionSpool — quota de bytes (warn default, enforce opt-in)', () => {
  it('conta bytes exatos (multibyte) e close().sizeBytes = stat.size; retomada não zera', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const spool = await openEntitySpoolWriter('org-quota', 'run-quota', 'lead');
    await spool.append([{ ID: '1', NAME: 'João — çãõ' }]);
    const meta = await spool.close();
    expect(meta.sizeBytes).toBe((await fs.stat(meta.spoolPath)).size);
    expect(meta.sizeBytes).toBeGreaterThan(JSON.stringify({ ID: '1', NAME: 'João — çãõ' }).length);

    const resumed = await openEntitySpoolWriter('org-quota', 'run-quota', 'lead', {
      append: true,
      initialRowCount: 1,
    });
    await resumed.append([{ ID: '2' }]);
    const meta2 = await resumed.close();
    expect(meta2.sizeBytes).toBe((await fs.stat(meta2.spoolPath)).size);
    expect(meta2.sizeBytes).toBeGreaterThan(meta.sizeBytes);
  });

  it('modo warn: cruza o teto da run, grava mesmo assim e alerta 1× por escopo', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const { logger } = await import('../../../../../lib/logger.js');
    vi.mocked(logger.warn).mockClear();
    const spool = await openEntitySpoolWriter('org-quota', 'run-warn', 'lead', {
      quota: { maxBytesPerRun: 10, mode: 'warn' },
    });
    await spool.append([{ ID: '1', NAME: 'página maior que o teto' }]);
    await spool.append([{ ID: '2', NAME: 'outra página acima do teto' }]);
    const meta = await spool.close();
    expect(meta.rowCount).toBe(2);
    expect(meta.sizeBytes).toBeGreaterThan(10);
    const quotaWarns = vi
      .mocked(logger.warn)
      .mock.calls.filter((c) => String(c[1]).includes('teto de bytes'));
    expect(quotaWarns).toHaveLength(1);
    expect(quotaWarns[0][0]).toMatchObject({ scope: 'run', limitBytes: 10, mode: 'warn' });
  });

  it('modo enforce: página que cruza não é gravada, erro tipado, spool anterior íntegro', async () => {
    const { openEntitySpoolWriter, SpoolQuotaExceededError, inspectEntitySpool } = await import(
      '../extractionSpool.js'
    );
    const first = await openEntitySpoolWriter('org-quota', 'run-enforce', 'lead');
    await first.append([{ ID: '1' }]);
    const { sizeBytes } = await first.close();

    const spool = await openEntitySpoolWriter('org-quota', 'run-enforce', 'lead', {
      append: true,
      initialRowCount: 1,
      quota: { maxBytesPerRun: sizeBytes + 5, mode: 'enforce' },
    });
    await expect(spool.append([{ ID: '2', NAME: 'não cabe' }])).rejects.toBeInstanceOf(
      SpoolQuotaExceededError,
    );
    const meta = await spool.close();
    expect(meta.rowCount).toBe(1);
    expect(meta.sizeBytes).toBe(sizeBytes);
    expect((await inspectEntitySpool('org-quota', 'run-enforce', 'lead')).rowCount).toBe(1);
  });

  it('quota por org soma runs vizinhas da mesma org (baseline na abertura)', async () => {
    const { openEntitySpoolWriter, SpoolQuotaExceededError } = await import(
      '../extractionSpool.js'
    );
    const neighbor = await openEntitySpoolWriter('org-quota-org', 'run-vizinha', 'lead');
    await neighbor.append([{ ID: '1', NAME: 'x'.repeat(200) }]);
    await neighbor.close();

    const spool = await openEntitySpoolWriter('org-quota-org', 'run-nova', 'lead', {
      quota: { maxBytesPerOrg: 100, mode: 'enforce' },
    });
    await expect(spool.append([{ ID: '2' }])).rejects.toMatchObject({
      name: 'SpoolQuotaExceededError',
      scope: 'org',
    });
    await spool.discard();
    expect(SpoolQuotaExceededError).toBeDefined();
  });

  it('sem teto (0): nenhum alerta e comportamento atual preservado', async () => {
    const { openEntitySpoolWriter } = await import('../extractionSpool.js');
    const { logger } = await import('../../../../../lib/logger.js');
    vi.mocked(logger.warn).mockClear();
    const spool = await openEntitySpoolWriter('org-quota', 'run-sem-teto', 'lead', {
      quota: { maxBytesPerRun: 0, maxBytesPerOrg: 0, mode: 'enforce' },
    });
    await spool.append([{ ID: '1', NAME: 'x'.repeat(500) }]);
    expect((await spool.close()).rowCount).toBe(1);
    expect(
      vi.mocked(logger.warn).mock.calls.filter((c) => String(c[1]).includes('teto de bytes')),
    ).toHaveLength(0);
  });
});

describe('extractionSpool — symlink plantado recusado sem seguir', () => {
  it.skipIf(process.platform === 'win32')(
    'symlink no dir da run: open recusa (ELOOP) e nada é gravado no alvo',
    async () => {
      const { openEntitySpoolWriter } = await import('../extractionSpool.js');
      const outside = path.join(TMP_ROOT, 'outside-symlink-dir');
      await fs.mkdir(outside, { recursive: true });
      await fs.mkdir(path.join(TMP_ROOT, 'org-symlink'), { recursive: true });
      await fs.symlink(outside, path.join(TMP_ROOT, 'org-symlink', 'run-symlink'));
      await expect(openEntitySpoolWriter('org-symlink', 'run-symlink', 'lead')).rejects.toThrow(
        /symlink/,
      );
      expect(await fs.readdir(outside)).toEqual([]);
    },
  );

  it.skipIf(process.platform === 'win32')(
    'symlink no arquivo final: open recusa (ELOOP) e o alvo fica intacto',
    async () => {
      const { openEntitySpoolWriter } = await import('../extractionSpool.js');
      const outsideFile = path.join(TMP_ROOT, 'outside-symlink-file.txt');
      await fs.writeFile(outsideFile, 'sentinela');
      const spoolDirPath = path.join(TMP_ROOT, 'org-symlink-file', 'run-symlink', 'spool');
      await fs.mkdir(spoolDirPath, { recursive: true });
      await fs.symlink(outsideFile, path.join(spoolDirPath, 'lead.jsonl'));
      await expect(
        openEntitySpoolWriter('org-symlink-file', 'run-symlink', 'lead'),
      ).rejects.toMatchObject({ code: 'ELOOP' });
      expect(await fs.readFile(outsideFile, 'utf8')).toBe('sentinela');
    },
  );
});

describe('extractionSpool — permissões privadas (PII em disco)', () => {
  it.skipIf(process.platform === 'win32')(
    'spool e finais nascem 0o600 em dirs 0o700, inclusive pré-existentes 0644/0755',
    async () => {
      const { openEntitySpoolWriter, writeCsvFromSpool, writeXlsxFromSpools } = await import(
        '../extractionSpool.js'
      );
      const org = 'org-perm';
      const run = 'run-perm';
      // Pré-existente com permissão default (umask) — chmod deve apertar.
      const spoolDirPath = path.join(TMP_ROOT, org, run, 'spool');
      await fs.mkdir(spoolDirPath, { recursive: true });
      await fs.chmod(spoolDirPath, 0o755);
      await fs.chmod(path.join(TMP_ROOT, org, run), 0o755);
      await fs.writeFile(path.join(spoolDirPath, 'lead.jsonl'), '', { mode: 0o644 });

      const spool = await openEntitySpoolWriter(org, run, 'lead', { append: true });
      await spool.append([{ ID: '1', NAME: 'Ana' }]);
      const { spoolPath } = await spool.close();
      await writeCsvFromSpool(org, run, 'lead', spoolPath);
      await writeXlsxFromSpools(org, run, 'extraction.xlsx', [
        { entity: 'lead', label: 'Leads', rowCount: 1, spoolPath },
      ]);

      const mode = async (p: string) => (await fs.stat(p)).mode & 0o777;
      expect(await mode(path.join(TMP_ROOT, org, run))).toBe(0o700);
      expect(await mode(spoolDirPath)).toBe(0o700);
      expect(await mode(spoolPath)).toBe(0o600);
      expect(await mode(path.join(TMP_ROOT, org, run, 'lead.csv'))).toBe(0o600);
      expect(await mode(path.join(TMP_ROOT, org, run, 'extraction.xlsx'))).toBe(0o600);
    },
  );
});

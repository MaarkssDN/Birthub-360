import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs, { type Dirent } from 'node:fs/promises';
import path from 'node:path';
// Named exports apenas (sem `export default`/`export =` no .d.ts do pacote) — mesmo padrão de
// extractionFiles.ts.
import * as ExcelJS from 'exceljs';
import { env } from '../../../../config/env.js';
import { logger } from '../../../../lib/logger.js';
import { extractionStorageRoot, sanitizeCsvCell } from './extractionFiles.js';

/**
 * Spool incremental em disco para as extrações Bitrix (ONDA-022 / P1-03 item 5 — OOM).
 *
 * Antes desta mudança, `executeExtractionRun` acumulava TODOS os registros de TODAS as entidades
 * em memória (`ExtractionEntityDataset.rows`) e só então gerava CSV/JSON/XLSX — memória crescia
 * linearmente com o volume extraído. O spool grava cada página direto em disco (JSONL por
 * entidade) durante a paginação: o pico transitório passa a ser ~1 página; o XLSX final também é gerado em streaming (ver `writeXlsxFromSpools`).
 *
 * Este módulo só conhece caminhos de arquivo — quem decide QUANDO abrir/fechar o spool é
 * `extraction.ts`. Nada aqui toca Prisma nem a API do Bitrix.
 */

export interface EntitySpoolWriter {
  /** Acrescenta uma página de registros ao spool (JSONL — uma linha por registro). */
  append(rows: Record<string, unknown>[]): Promise<void>;
  /**
   * Fecha o arquivo e devolve metadados do spool (caminho + contagem real de linhas gravadas).
   * Faz `sync()` antes de fechar (1×/entidade): após o close, as páginas contadas estão
   * duráveis em disco. Janela residual: crash ANTES do close pode perder páginas já
   * contadas no progresso — a retomada detecta a divergência via `inspectEntitySpool`
   * e refaz a entidade (integridade preservada, custo é re-extração).
   */
  close(): Promise<{ spoolPath: string; rowCount: number; sizeBytes: number }>;
  /** Descarta o spool (cancelamento/falha) — remove o arquivo parcial do disco. */
  discard(): Promise<void>;
}

export interface SpooledDatasetMeta {
  entity: string;
  label: string;
  rowCount: number;
  spoolPath: string;
  /** Bytes do spool no fechamento (quota/medição) — opcional p/ datasets reaproveitados. */
  sizeBytes?: number;
}

/** Quota de bytes do spool (DSP-H50-SPOOL-QUOTA-20261218). 0 = teto desligado. */
export interface SpoolQuotaOptions {
  maxBytesPerRun?: number;
  maxBytesPerOrg?: number;
  mode?: 'warn' | 'enforce';
}

/**
 * Página recusada por quota em modo `enforce` — lançada ANTES de gravar, spool anterior
 * íntegro e retomável. Quem orquestra (extraction.ts) trata como teto de páginas: run
 * PARCIAL com aviso, nunca truncamento silencioso nem falha da run inteira.
 */
export class SpoolQuotaExceededError extends Error {
  constructor(
    readonly scope: 'run' | 'org',
    readonly limitBytes: number,
    readonly usedBytes: number,
  ) {
    super(
      `Teto de armazenamento da extração atingido (${scope}: ${usedBytes} > ${limitBytes} bytes) — página não gravada.`,
    );
    this.name = 'SpoolQuotaExceededError';
  }
}

function runDir(organizationId: string, runId: string): string {
  // Mesma raiz de extractionFiles.ts — `organizationId`/`runId` são ids do sistema (cuid),
  // path.basename é defesa em profundidade contra traversal, igual ao módulo irmão.
  return path.join(extractionStorageRoot(), path.basename(organizationId), path.basename(runId));
}

function spoolDir(organizationId: string, runId: string): string {
  return path.join(runDir(organizationId, runId), 'spool');
}

// PII em claro em disco (spool + finais): dirs 0o700/arquivos 0o600, sem depender do umask.
// chmod após mkdir/open cobre dirs/arquivos pré-existentes criados com permissão default.
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

// Symlink plantado em org/run/spool ou no arquivo final desviaria PII para fora da raiz
// privada. A raiz configurada é confiável (pode ser symlink legítimo de deploy/tmpdir);
// os segmentos abaixo dela (ids do sistema) nunca podem ser. `lstat` por segmento +
// O_NOFOLLOW no open recusam sem seguir. Residual declarado: troca do segmento entre o
// lstat e o open (TOCTOU) exigiria acesso de escrita num dir 0o700 do próprio processo.
const O_NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;

function symlinkError(targetPath: string): NodeJS.ErrnoException {
  const err = new Error(
    `Caminho do spool é symlink ou não é diretório — recusado sem seguir: ${targetPath}`,
  ) as NodeJS.ErrnoException;
  err.code = 'ELOOP';
  return err;
}

async function ensurePrivateDir(dir: string): Promise<void> {
  const root = extractionStorageRoot();
  const relative = path.relative(root, dir);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    await fs.mkdir(dir, { recursive: true, mode: DIR_MODE });
    await fs.chmod(dir, DIR_MODE);
    return;
  }
  await fs.mkdir(root, { recursive: true, mode: DIR_MODE });
  let current = root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw symlinkError(current);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      await fs.mkdir(current, { mode: DIR_MODE }).catch(async (mkdirErr) => {
        // Corrida com outro processo criando o mesmo segmento: só aceita se for dir real.
        if ((mkdirErr as NodeJS.ErrnoException).code !== 'EEXIST') throw mkdirErr;
        const stat = await fs.lstat(current);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw symlinkError(current);
      });
    }
    await fs.chmod(current, DIR_MODE);
  }
}

async function openPrivateFile(filePath: string, flags: 'w' | 'a') {
  const numericFlags =
    (flags === 'w'
      ? fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC
      : fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND) | O_NOFOLLOW;
  const handle = await fs.open(filePath, numericFlags, FILE_MODE);
  await handle.chmod(FILE_MODE);
  return handle;
}

function spoolFilePath(organizationId: string, runId: string, entity: string): string {
  return path.join(spoolDir(organizationId, runId), `${path.basename(entity)}.jsonl`);
}

/** Soma bytes de arquivos regulares sob `dir` (só metadados, sem ler conteúdo nem seguir symlink). */
async function sumTreeBytes(dir: string): Promise<number> {
  let total = 0;
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw err;
  }
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await sumTreeBytes(entryPath);
    else if (entry.isFile()) total += (await fs.lstat(entryPath)).size;
    // Symlink/outros: nunca seguir nem contar (mesmo princípio da varredura de órfãos).
  }
  return total;
}

/**
 * Abre o spool JSONL de uma entidade. Por padrão trunca ('w'); com `options.append`, retoma o
 * spool do segmento anterior sem truncar — usado só quando o cursor já avançou além das
 * páginas gravadas, para a retomada não duplicar registros no arquivo final.
 */
/**
 * Inspeciona o spool persistido de uma entidade (retomada após restart): conta as linhas
 * JSON válidas em disco. `exists:false` quando não há arquivo. Quem chama só retoma se
 * `rowCount` bater exatamente com o progresso persistido — divergência (escrita parcial,
 * arquivo removido, outro processo) força refazer a entidade, nunca duplicar/pular.
 */
export async function inspectEntitySpool(
  organizationId: string,
  runId: string,
  entity: string,
): Promise<{ exists: boolean; rowCount: number; spoolPath: string; errorCode?: string }> {
  const filePath = spoolFilePath(organizationId, runId, entity);
  let rowCount = 0;
  try {
    for await (const _row of iterateSpoolRows(filePath)) rowCount++;
  } catch (err) {
    // ENOENT é ausência esperada (entidade ainda não gravada) — silêncio. Qualquer outro
    // erro (permissão, IO) também força refazer a entidade, mas a causa não pode sumir:
    // log com org/run/entidade/código, sem conteúdo do spool (PII).
    const errorCode = (err as NodeJS.ErrnoException | null)?.code;
    if (errorCode === 'ENOENT') {
      return { exists: false, rowCount: 0, spoolPath: filePath };
    }
    logger.warn(
      { organizationId, runId, entity, errorCode },
      '[bitrix] Falha ao inspecionar spool da entidade — entidade será refeita',
    );
    return { exists: false, rowCount: 0, spoolPath: filePath, errorCode };
  }
  return { exists: true, rowCount, spoolPath: filePath };
}

/** Trunca o spool para as primeiras `keepRows` linhas válidas (streaming via arquivo temp). */
export async function truncateEntitySpool(
  organizationId: string,
  runId: string,
  entity: string,
  keepRows: number,
): Promise<void> {
  const filePath = spoolFilePath(organizationId, runId, entity);
  // Temp único por operação: nome fixo colidia entre truncates simultâneos e um crash
  // deixava PII no mesmo caminho previsível. Sufixo pid+UUID; a classe C da varredura
  // de órfãos reconhece este formato (e o legado sem sufixo).
  const tmpPath = `${filePath}.truncate-tmp-${process.pid}-${randomUUID()}`;
  try {
    const out = await openPrivateFile(tmpPath, 'w');
    try {
      let kept = 0;
      for await (const row of iterateSpoolRows(filePath)) {
        if (kept >= keepRows) break;
        await out.appendFile(`${JSON.stringify(row)}\n`);
        kept++;
      }
    } finally {
      await out.close();
    }
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    // Erro não deixa temp com PII para trás; falha da limpeza é visível, nunca engolida.
    await fs.rm(tmpPath, { force: true }).catch((rmErr) => {
      logger.error(
        { err: rmErr, organizationId, runId, entity },
        '[bitrix] Falha ao remover temp de truncate do spool — PII residual em disco até varredura de órfãos/expurgo',
      );
    });
    throw err;
  }
}

export async function openEntitySpoolWriter(
  organizationId: string,
  runId: string,
  entity: string,
  /**
   * Retomada por cursor: `append` reabre o spool existente sem truncar (segmento anterior já
   * gravado e cursor já avançado além dele) e `initialRowCount` preserva a contagem real.
   * Sem `append`, comportamento original: trunca e recomeça do zero.
   */
  options?: { append?: boolean; initialRowCount?: number },
): Promise<EntitySpoolWriter> {
  const filePath = spoolFilePath(organizationId, runId, entity);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const handle = await fs.open(filePath, options?.append ? 'a' : 'w');
  let rowCount = options?.append ? (options.initialRowCount ?? 0) : 0;
  options?: { append?: boolean; initialRowCount?: number; quota?: SpoolQuotaOptions },
  await ensurePrivateDir(path.dirname(filePath));
  const handle = await openPrivateFile(filePath, options?.append ? 'a' : 'w');
  // Bytes já em disco na retomada contam para o total (simétrico ao initialRowCount);
  // truncando, o arquivo acabou de nascer vazio.
  let sizeBytes = options?.append ? (await handle.stat()).size : 0;
  let closed = false;

  // Quota: baseline = resto da árvore (run/org) sem este arquivo, medido 1× na abertura
  // (cache por writer; entidades são sequenciais, cada abertura remede). Sem teto
  // configurado não há varredura nenhuma — comportamento atual preservado. Corrida entre
  // runs simultâneas da mesma org é aproximação declarada (proteção de volume, não
  // contabilidade exata).
  const quota: Required<SpoolQuotaOptions> = {
    maxBytesPerRun: options?.quota?.maxBytesPerRun ?? env.BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_RUN,
    maxBytesPerOrg: options?.quota?.maxBytesPerOrg ?? env.BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_ORG,
    mode: options?.quota?.mode ?? env.BITRIX_EXTRACTION_SPOOL_QUOTA_MODE,
  };
  const baselineRunBytes =
    quota.maxBytesPerRun > 0
      ? Math.max((await sumTreeBytes(runDir(organizationId, runId))) - sizeBytes, 0)
      : 0;
  const baselineOrgBytes =
    quota.maxBytesPerOrg > 0
      ? Math.max(
          (await sumTreeBytes(path.join(extractionStorageRoot(), path.basename(organizationId)))) -
            sizeBytes,
          0,
        )
      : 0;
  const warnedScopes = new Set<'run' | 'org'>();
  const checkQuota = (chunkBytes: number): void => {
    const scopes = [
      {
        scope: 'run' as const,
        limit: quota.maxBytesPerRun,
        used: baselineRunBytes + sizeBytes + chunkBytes,
      },
      {
        scope: 'org' as const,
        limit: quota.maxBytesPerOrg,
        used: baselineOrgBytes + sizeBytes + chunkBytes,
      },
    ];
    for (const { scope, limit, used } of scopes) {
      if (limit <= 0) continue;
      // Alerta a 80% (e no cruzamento), 1× por escopo/writer, sem PII — só ids e números.
      if (used >= limit * 0.8 && !warnedScopes.has(scope)) {
        warnedScopes.add(scope);
        logger.warn(
          {
            organizationId,
            runId,
            entity,
            scope,
            usedBytes: used,
            limitBytes: limit,
            mode: quota.mode,
          },
          '[bitrix] Spool de extração próximo/acima do teto de bytes configurado',
        );
      }
      if (quota.mode === 'enforce' && used > limit) {
        throw new SpoolQuotaExceededError(scope, limit, used);
      }
    }
  };

  return {
    async append(rows) {
      if (closed) throw new Error(`Spool da entidade '${entity}' já foi fechado.`);
      if (rows.length === 0) return;
      const chunk = `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
      const chunkBytes = Buffer.byteLength(chunk);
      checkQuota(chunkBytes); // enforce: lança antes de gravar — página recusada não entra
      await handle.appendFile(chunk);
      rowCount += rows.length;
      sizeBytes += chunkBytes;
    },
    async close() {
      if (closed) return { spoolPath: filePath, rowCount, sizeBytes };
      closed = true;
      // sync antes do close: sem ele, crash do SO pode perder páginas já contadas e a
      // retomada refaz a entidade inteira. Erro de sync propaga (close no finally não
      // vaza o handle) — quem chama não pode tratar o spool como durável.
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      return { spoolPath: filePath, rowCount, sizeBytes };
    },
    async discard() {
      // Não lança (cancelamento/falha não pode virar outra falha), mas erro aqui deixa PII
      // residual em disco — precisa ser visível com org/run/entidade, nunca engolido em silêncio.
      if (!closed) {
        closed = true;
        await handle.close().catch((err) => {
          logger.error(
            { err, organizationId, runId, entity },
            '[bitrix] Falha ao fechar spool no descarte — arquivo parcial pode restar em disco',
          );
        });
      }
      await fs.rm(filePath, { force: true }).catch((err) => {
        logger.error(
          { err, organizationId, runId, entity },
          '[bitrix] Falha ao remover spool descartado — PII residual em disco até expurgo/exclusão da run',
        );
      });
    },
  };
}

/** Itera os registros de um spool JSONL sem carregar o arquivo inteiro em memória. */
export async function* iterateSpoolRows(
  spoolPath: string,
): AsyncGenerator<Record<string, unknown>> {
  const handle = await fs.open(spoolPath, fsConstants.O_RDONLY | O_NOFOLLOW);
  try {
    const stream = handle.createReadStream({ encoding: 'utf8' });
    let buffer = '';
    for await (const chunk of stream) {
      buffer += chunk;
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf('\n');
        if (!line.trim()) continue;
        try {
          yield JSON.parse(line) as Record<string, unknown>;
        } catch {}
      }
    }
    if (buffer.trim()) {
      try {
        yield JSON.parse(buffer) as Record<string, unknown>;
      } catch {
        // idem — cauda sem newline final.
      }
    }
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/**
 * Passagem única sobre o spool: união ordenada (primeira ocorrência) das chaves — mesmo
 * critério de `toCsv`/`buildXlsxWorkbook`, mas sem reter nenhuma linha em memória.
 */
async function collectSpoolHeaders(spoolPath: string): Promise<string[]> {
  const headerSet = new Set<string>();
  for await (const row of iterateSpoolRows(spoolPath)) {
    for (const key of Object.keys(row)) headerSet.add(key);
  }
  return Array.from(headerSet);
}

/** Remove quebras de fórmula em células XLSX — mesmo critério de `serializeCell` em extractionFiles. */
function serializeXlsxCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const serialized = JSON.stringify(value);
  return /^[=+\-@\t\r]/.test(serialized) ? `'${serialized}` : serialized;
}

function safeSheetName(label: string): string {
  return label.replace(/[[\]*/\\?:]/g, ' ').slice(0, 31) || 'Dados';
}

const CSV_FLUSH_BATCH = 5_000;

/**
 * Gera o CSV de UMA entidade direto do spool — duas passagens em disco (cabeçalho, depois
 * linhas em lotes), zero linhas retidas em heap. Mesmo formato de `toCsv`: `;` delimitador,
 * aspas quando necessário, BOM UTF-8 no início.
 */
export async function writeCsvFromSpool(
  organizationId: string,
  runId: string,
  entity: string,
  spoolPath: string,
): Promise<{ sizeBytes: number }> {
  const headers = await collectSpoolHeaders(spoolPath);
  const filename = `${path.basename(entity)}.csv`;
  const target = path.join(runDir(organizationId, runId), path.basename(filename));
  await ensurePrivateDir(path.dirname(target));

  const out = await openPrivateFile(target, 'w');
  try {
    if (headers.length === 0) {
      await out.writeFile('﻿');
    } else {
      await out.writeFile(`﻿${headers.join(';')}\r\n`);
      let batch: string[] = [];
      for await (const row of iterateSpoolRows(spoolPath)) {
        batch.push(headers.map((h) => sanitizeCsvCell(row[h])).join(';'));
        if (batch.length >= CSV_FLUSH_BATCH) {
          await out.appendFile(`${batch.join('\r\n')}\r\n`);
          batch = [];
        }
      }
      if (batch.length > 0) await out.appendFile(batch.join('\r\n'));
    }
  } finally {
    await out.close();
  }

  const stat = await fs.stat(target);
  return { sizeBytes: stat.size };
}

/** Gera o JSON consolidado fazendo streaming dos spools — nunca monta o payload inteiro em heap. */
export async function writeJsonFromSpools(
  organizationId: string,
  runId: string,
  generatedAt: string,
  datasets: SpooledDatasetMeta[],
): Promise<{ sizeBytes: number }> {
  const filename = 'extraction.json';
  const target = path.join(runDir(organizationId, runId), path.basename(filename));
  await ensurePrivateDir(path.dirname(target));

  const out = await openPrivateFile(target, 'w');
  try {
    await out.writeFile(
      `{\n  "generatedAt": ${JSON.stringify(generatedAt)},\n  "entities": ${JSON.stringify(
        datasets.map((d) => ({ entity: d.entity, label: d.label, count: d.rowCount })),
      )},\n  "data": {\n`,
    );
    const JSON_FLUSH_BATCH = 2_000;
    for (let i = 0; i < datasets.length; i++) {
      const dataset = datasets[i];
      await out.appendFile(`    ${JSON.stringify(dataset.entity)}: [\n`);
      let first = true;
      let batch: string[] = [];
      for await (const row of iterateSpoolRows(dataset.spoolPath)) {
        batch.push(`      ${JSON.stringify(row)}`);
        if (batch.length >= JSON_FLUSH_BATCH) {
          await out.appendFile(`${first ? '' : ',\n'}${batch.join(',\n')}`);
          first = false;
          batch = [];
        }
      }
      if (batch.length > 0) {
        await out.appendFile(`${first ? '' : ',\n'}${batch.join(',\n')}`);
      }
      await out.appendFile('\n    ]');
      if (i < datasets.length - 1) await out.appendFile(',');
      await out.appendFile('\n');
    }
    await out.appendFile('  }\n}\n');
  } finally {
    await out.close();
  }

  const stat = await fs.stat(target);
  return { sizeBytes: stat.size };
}

/**
 * Workbook XLSX consolidado em STREAMING (FIX-BITRIX-BATCH-3): usa o WorkbookWriter do
 * ExcelJS gravando direto no arquivo final, linha a linha com commit por linha — elimina
 * o piso O(n) em heap do workbook em memória + Buffer inteiro da implementação anterior.
 * Duas passagens pelo spool por entidade (cabeçalhos, depois linhas), ambas em disco.
 */
export async function writeXlsxFromSpools(
  organizationId: string,
  runId: string,
  filename: string,
  datasets: SpooledDatasetMeta[],
): Promise<{ sizeBytes: number }> {
  const dir = runDir(organizationId, runId);
  await ensurePrivateDir(dir);
  const target = path.join(dir, path.basename(filename));
  // Pré-cria 0o600: o WorkbookWriter trunca o existente preservando o mode.
  await (await openPrivateFile(target, 'w')).close();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: target,
    useStyles: true,
    useSharedStrings: false,
  });
  workbook.creator = 'Birth Hub 360 Prospector — Extrações Bitrix24';
  workbook.created = new Date();

  for (const dataset of datasets) {
    const sheet = workbook.addWorksheet(safeSheetName(dataset.label));
    const headerSet = new Set<string>();
    for await (const row of iterateSpoolRows(dataset.spoolPath)) {
      for (const key of Object.keys(row)) headerSet.add(key);
    }
    const headers = Array.from(headerSet);
    if (headers.length === 0) {
      sheet
        .addRow(['Nenhum registro encontrado para esta entidade com os filtros aplicados.'])
        .commit();
      sheet.commit();
      continue;
    }
    sheet.columns = headers.map((h) => ({
      header: h,
      key: h,
      width: Math.min(40, Math.max(12, h.length + 2)),
    }));
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
    for await (const row of iterateSpoolRows(dataset.spoolPath)) {
      sheet
        .addRow(
          headers.reduce<Record<string, unknown>>((acc, h) => {
            acc[h] = serializeXlsxCell(row[h]);
            return acc;
          }, {}),
        )
        .commit();
    }
    sheet.commit();
  }
  if (datasets.length === 0) {
    const sheet = workbook.addWorksheet('Sem dados');
    sheet.commit();
  }
  await workbook.commit();
  const stat = await fs.stat(target);
  return { sizeBytes: stat.size };
}

/** Remove o diretório de spools de uma execução após a geração bem-sucedida dos arquivos finais. */
export async function deleteExtractionSpool(organizationId: string, runId: string): Promise<void> {
  await fs.rm(spoolDir(organizationId, runId), { recursive: true, force: true });
}

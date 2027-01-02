import fs from 'node:fs/promises';
import path from 'node:path';
// Named exports apenas (sem `export default`/`export =` no .d.ts do pacote) — mesmo padrão de
// extractionFiles.ts.
import * as ExcelJS from 'exceljs';
import { logger } from '../../../../lib/logger.js';
import { sanitizeCsvCell } from './extractionFiles.js';

/**
 * Spool incremental em disco para as extrações Bitrix (ONDA-022 / P1-03 item 5 — OOM).
 *
 * Antes desta mudança, `executeExtractionRun` acumulava TODOS os registros de TODAS as entidades
 * em memória (`ExtractionEntityDataset.rows`) e só então gerava CSV/JSON/XLSX — memória crescia
 * linearmente com o volume extraído. O spool grava cada página direto em disco (JSONL por
 * entidade) durante a paginação: o pico transitório passa a ser ~1 página; o piso final é o
 * workbook XLSX (inerentemente O(n) — ver `buildXlsxWorkbookFromSpools`).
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
  close(): Promise<{ spoolPath: string; rowCount: number }>;
  /** Descarta o spool (cancelamento/falha) — remove o arquivo parcial do disco. */
  discard(): Promise<void>;
}

export interface SpooledDatasetMeta {
  entity: string;
  label: string;
  rowCount: number;
  spoolPath: string;
}

function runDir(organizationId: string, runId: string): string {
  // Mesma raiz de extractionFiles.ts — `organizationId`/`runId` são ids do sistema (cuid),
  // path.basename é defesa em profundidade contra traversal, igual ao módulo irmão.
  return path.join(
    path.resolve(process.env.BITRIX_EXTRACTION_STORAGE_DIR || './data/bitrix-extractions'),
    path.basename(organizationId),
    path.basename(runId),
  );
}

function spoolDir(organizationId: string, runId: string): string {
  return path.join(runDir(organizationId, runId), 'spool');
}

function spoolFilePath(organizationId: string, runId: string, entity: string): string {
  return path.join(spoolDir(organizationId, runId), `${path.basename(entity)}.jsonl`);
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
): Promise<{ exists: boolean; rowCount: number; spoolPath: string }> {
  const filePath = spoolFilePath(organizationId, runId, entity);
  let rowCount = 0;
  try {
    for await (const _row of iterateSpoolRows(filePath)) rowCount++;
  } catch {
    return { exists: false, rowCount: 0, spoolPath: filePath };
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
  const tmpPath = `${filePath}.truncate-tmp`;
  const out = await fs.open(tmpPath, 'w');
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
}

/** Trunca linhas além do cursor persistido; devolve o rowCount resultante. */
export async function truncateSpoolExcess(
  organizationId: string,
  runId: string,
  entity: string,
  spoolInfo: { exists: boolean; rowCount: number },
  processed: number,
): Promise<number> {
  if (!spoolInfo.exists || spoolInfo.rowCount <= processed) return spoolInfo.rowCount;
  await truncateEntitySpool(organizationId, runId, entity, processed);
  return processed;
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
  let closed = false;

  return {
    async append(rows) {
      if (closed) throw new Error(`Spool da entidade '${entity}' já foi fechado.`);
      if (rows.length === 0) return;
      const chunk = `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
      await handle.appendFile(chunk);
      rowCount += rows.length;
    },
    async close() {
      if (closed) return { spoolPath: filePath, rowCount };
      closed = true;
      // sync antes do close: sem ele, crash do SO pode perder páginas já contadas e a
      // retomada refaz a entidade inteira. Erro de sync propaga (close no finally não
      // vaza o handle) — quem chama não pode tratar o spool como durável.
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      return { spoolPath: filePath, rowCount };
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
  const handle = await fs.open(spoolPath, 'r');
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
  await fs.mkdir(path.dirname(target), { recursive: true });

  const out = await fs.open(target, 'w');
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
  await fs.mkdir(path.dirname(target), { recursive: true });

  const out = await fs.open(target, 'w');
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
 * Workbook XLSX consolidado lendo os spools linha a linha. LIMITAÇÃO DOCUMENTADA: o ExcelJS
 * monta o workbook inteiro em memória antes de serializar — o XLSX continua O(n) em heap por
 * natureza do formato. O que esta mudança elimina é a retenção dos registros em
 * `Record<string,unknown>[]` durante a paginação e as strings CSV/JSON completas simultâneas;
 * o piso de memória passa a ser o workbook, não páginas+datasets+payloads inteiros.
 */
export async function buildXlsxWorkbookFromSpools(datasets: SpooledDatasetMeta[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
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
      sheet.addRow(['Nenhum registro encontrado para esta entidade com os filtros aplicados.']);
      continue;
    }

    sheet.columns = headers.map((h) => ({
      header: h,
      key: h,
      width: Math.min(40, Math.max(12, h.length + 2)),
    }));
    for await (const row of iterateSpoolRows(dataset.spoolPath)) {
      sheet.addRow(
        headers.reduce<Record<string, unknown>>((acc, h) => {
          acc[h] = serializeXlsxCell(row[h]);
          return acc;
        }, {}),
      );
    }
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  }

  if (workbook.worksheets.length === 0) {
    workbook.addWorksheet('Sem dados');
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/** Remove o diretório de spools de uma execução após a geração bem-sucedida dos arquivos finais. */
export async function deleteExtractionSpool(organizationId: string, runId: string): Promise<void> {
  await fs.rm(spoolDir(organizationId, runId), { recursive: true, force: true });
}

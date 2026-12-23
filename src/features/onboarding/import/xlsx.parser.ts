/**
 * Leitura XLSX defensiva para importação (Agente 28 — Milo).
 *
 * Sem dependência nova: lê o diretório central do ZIP e infla só as partes
 * necessárias (sharedStrings + primeira planilha) com `node:zlib`, impondo
 * limites anti zip-bomb ANTES de descomprimir qualquer coisa:
 * nº de entradas, tamanho descomprimido total/por entrada, razão de
 * compressão, nomes com path traversal, macros (vbaProject) e entradas
 * criptografadas são rejeitados. Fórmulas nunca são avaliadas — só o valor
 * em cache gravado pelo Excel é lido, como texto.
 */
import { inflateRawSync } from 'node:zlib';
import { CsvImportError } from './csv.parser.js';

export type ImportFileFormat = 'csv' | 'xlsx' | 'xls-legacy' | 'unknown';

/** Detecta formato por magic bytes (extensão mente; conteúdo, não). */
export function detectImportFormat(buffer: Buffer): ImportFileFormat {
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return 'xlsx';
  }
  // OLE2 Compound File = .xls antigo (binário, sem suporte — pedir conversão).
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
  ) {
    return 'xls-legacy';
  }
  const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
  const hasBinaryControl = sample.some(
    (byte) => byte === 0 || byte < 0x09 || (byte > 0x0d && byte < 0x20),
  );
  return hasBinaryControl ? 'unknown' : 'csv';
}

export interface XlsxLimits {
  maxEntries?: number;
  maxUncompressedBytes?: number;
  maxCompressionRatio?: number;
  maxRows?: number;
  maxColumns?: number;
  maxCellLength?: number;
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  encrypted: boolean;
}

function readCentralDirectory(buffer: Buffer, limits: Required<XlsxLimits>): ZipEntry[] {
  // End Of Central Directory: procura a assinatura a partir do fim.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65_536); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0)
    throw new CsvImportError(
      'XLSX_INVALID',
      'Arquivo XLSX inválido: diretório ZIP não encontrado.',
    );
  const entryCount = buffer.readUInt16LE(eocd + 10);
  if (entryCount > limits.maxEntries) {
    throw new CsvImportError(
      'XLSX_TOO_MANY_ENTRIES',
      `XLSX com ${entryCount} entradas excede o limite de ${limits.maxEntries}.`,
    );
  }
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let totalUncompressed = 0;
  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new CsvImportError('XLSX_INVALID', 'Arquivo XLSX inválido: entrada ZIP corrompida.');
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');

    if (name.includes('..') || name.startsWith('/') || name.startsWith('\\')) {
      throw new CsvImportError('XLSX_UNSAFE_ENTRY', `Entrada XLSX com caminho inseguro: ${name}`);
    }
    if (/vbaProject/i.test(name)) {
      throw new CsvImportError(
        'XLSX_MACRO',
        'Planilha com macro (vbaProject) não é aceita na importação.',
      );
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > limits.maxUncompressedBytes) {
      throw new CsvImportError(
        'XLSX_ZIP_BOMB',
        `XLSX descomprimido excede ${limits.maxUncompressedBytes} bytes (possível zip-bomb).`,
      );
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > limits.maxCompressionRatio) {
      throw new CsvImportError(
        'XLSX_ZIP_BOMB',
        `Entrada ${name} com razão de compressão suspeita (${Math.round(uncompressedSize / compressedSize)}x).`,
      );
    }
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      encrypted: (flags & 0x1) !== 0,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function extractEntry(buffer: Buffer, entry: ZipEntry, limits: Required<XlsxLimits>): Buffer {
  if (entry.encrypted) {
    throw new CsvImportError(
      'XLSX_ENCRYPTED',
      `Entrada XLSX criptografada não suportada: ${entry.name}`,
    );
  }
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new CsvImportError('XLSX_INVALID', `Entrada XLSX corrompida: ${entry.name}`);
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLength + extraLength;
  const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  let content: Buffer;
  if (entry.method === 0) {
    content = Buffer.from(compressed);
  } else if (entry.method === 8) {
    content = inflateRawSync(compressed, { maxOutputLength: limits.maxUncompressedBytes });
  } else {
    throw new CsvImportError(
      'XLSX_UNSUPPORTED_METHOD',
      `Método de compressão não suportado (${entry.method}) em ${entry.name}.`,
    );
  }
  if (content.length !== entry.uncompressedSize) {
    throw new CsvImportError(
      'XLSX_INVALID',
      `Tamanho descomprimido diverge do declarado em ${entry.name}.`,
    );
  }
  return content;
}

function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const parts = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlText(m[1]));
    strings.push(parts.join(''));
  }
  return strings;
}

function columnIndex(cellRef: string): number {
  let index = 0;
  for (const char of cellRef) {
    if (char < 'A' || char > 'Z') break;
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

export interface XlsxSheetData {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * Extrai a primeira planilha como cabeçalhos + registros de texto, prontos
 * para o mesmo pipeline do CSV (validação/dedup/tenant). Linha 1 = cabeçalho.
 */
export function extractXlsxRows(buffer: Buffer, options: XlsxLimits = {}): XlsxSheetData {
  if (detectImportFormat(buffer) !== 'xlsx') {
    throw new CsvImportError('XLSX_INVALID', 'Arquivo não é XLSX (assinatura ZIP ausente).');
  }
  const limits: Required<XlsxLimits> = {
    maxEntries: options.maxEntries ?? 256,
    maxUncompressedBytes: options.maxUncompressedBytes ?? 50 * 1024 * 1024,
    maxCompressionRatio: options.maxCompressionRatio ?? 100,
    maxRows: options.maxRows ?? 100_000,
    maxColumns: options.maxColumns ?? 256,
    maxCellLength: options.maxCellLength ?? 32_768,
  };
  const entries = readCentralDirectory(buffer, limits);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));

  const sharedEntry = byName.get('xl/sharedStrings.xml');
  const sharedStrings = sharedEntry
    ? parseSharedStrings(extractEntry(buffer, sharedEntry, limits).toString('utf8'))
    : [];

  const sheetEntry =
    byName.get('xl/worksheets/sheet1.xml') ??
    entries.find((entry) => /^xl\/worksheets\/[^/]+\.xml$/.test(entry.name));
  if (!sheetEntry) {
    throw new CsvImportError('XLSX_INVALID', 'XLSX sem planilha (xl/worksheets/*.xml).');
  }
  const sheetXml = extractEntry(buffer, sheetEntry, limits).toString('utf8');

  const grid: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    if (grid.length > limits.maxRows) {
      throw new CsvImportError(
        'XLSX_TOO_MANY_ROWS',
        `Planilha excede o limite de ${limits.maxRows} linhas.`,
      );
    }
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\s+([^>]*)>([\s\S]*?)<\/c>|<c\s+([^>]*)\/>/g)) {
      const attrs = cellMatch[1] ?? cellMatch[3] ?? '';
      const inner = cellMatch[2] ?? '';
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1] ?? '';
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
      const index = ref ? columnIndex(ref) : cells.length;
      if (index >= limits.maxColumns) {
        throw new CsvImportError(
          'XLSX_TOO_MANY_COLUMNS',
          `Planilha excede o limite de ${limits.maxColumns} colunas.`,
        );
      }
      let value = '';
      if (type === 'inlineStr') {
        value = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
          .map((m) => decodeXmlText(m[1]))
          .join('');
      } else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
        if (type === 's') value = sharedStrings[Number(raw)] ?? '';
        else if (type === 'b') value = raw === '1' ? 'true' : 'false';
        else value = decodeXmlText(raw);
      }
      if (value.length > limits.maxCellLength) {
        throw new CsvImportError(
          'XLSX_CELL_TOO_LARGE',
          `Célula ${ref} excede ${limits.maxCellLength} caracteres.`,
        );
      }
      while (cells.length <= index) cells.push('');
      cells[index] = value;
    }
    grid.push(cells);
  }

  if (grid.length === 0) {
    throw new CsvImportError('EMPTY_FILE', 'Planilha XLSX vazia: nenhum cabeçalho encontrado.');
  }
  const headers = grid[0].map((header) => header.trim());
  if (
    headers.some((header) => !header) ||
    new Set(headers.map((h) => h.toLowerCase())).size !== headers.length
  ) {
    throw new CsvImportError('INVALID_HEADERS', 'Cabeçalhos da planilha vazios ou duplicados.');
  }
  const rows = grid
    .slice(1)
    .map((cells) =>
      Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])),
    );
  return { headers, rows };
}

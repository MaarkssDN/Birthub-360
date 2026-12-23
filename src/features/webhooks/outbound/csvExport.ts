/**
 * Serialização CSV segura da exportação (Lia 29, 5ª frente).
 *
 * Dado de tenant vai parar em Excel/Sheets de quem baixa: célula começando com
 * =, +, -, @ (ou tab/CR antes deles) é fórmula executável na planilha de quem
 * abre — CSV injection clássico a partir de nome/observação de lead. Aqui toda
 * célula de texto perigosa é neutralizada com apóstrofo, aspas/quebras são
 * escapadas no padrão RFC 4180 e número de verdade continua número (negativo
 * legítimo não vira texto).
 */

export type CsvCellValue = string | number | boolean | null | undefined | Date;

const FORMULA_PREFIX = /^[\t\r ]*[=+\-@|%]/;

export function escapeCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('CSV export: non-finite number cell');
    return String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = value instanceof Date ? value.toISOString() : String(value);
  const safe = FORMULA_PREFIX.test(text) ? `'${text}` : text;
  return /[",\r\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvCellValue;
}

const DEFAULT_MAX_ROWS = 100_000;

/**
 * Monta o CSV completo (CRLF, BOM opcional para Excel pt-BR). Colunas vazias/
 * duplicadas e estouro do teto de linhas lançam em vez de gerar arquivo
 * truncado em silêncio — exportação parcial sem aviso é dado errado com cara
 * de certo.
 */
export function buildCsvExport<T>(
  rows: readonly T[],
  columns: readonly CsvColumn<T>[],
  options: { maxRows?: number; bom?: boolean } = {},
): string {
  if (columns.length === 0) throw new Error('CSV export: at least one column is required');
  const headers = columns.map((column) => column.header?.trim());
  if (headers.some((header) => !header)) throw new Error('CSV export: empty column header');
  if (new Set(headers).size !== headers.length) {
    throw new Error('CSV export: duplicate column header');
  }
  const maxRows =
    typeof options.maxRows === 'number' && Number.isFinite(options.maxRows) && options.maxRows > 0
      ? Math.floor(options.maxRows)
      : DEFAULT_MAX_ROWS;
  if (rows.length > maxRows) {
    throw new Error(`CSV export: ${rows.length} rows exceeds limit of ${maxRows}`);
  }
  const lines = [headers.map((header) => escapeCsvCell(header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCsvCell(column.value(row))).join(','));
  }
  return `${options.bom ? '\uFEFF' : ''}${lines.join('\r\n')}\r\n`;
}

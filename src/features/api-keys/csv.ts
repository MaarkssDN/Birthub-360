// Base compartilhada dos exports CSV locais de chaves de API (auditoria e
// lista). Delimitador `;` + BOM UTF-8 + CRLF: padrão de compatibilidade com
// Excel PT-BR usado nos demais exports CSV da casa.

function csvCell(value: string): string {
  // Anti-fórmula: célula começando (após espaços/tabs) com = + - @ vira texto
  // com apóstrofo, para planilha não executar como fórmula.
  const safe = /^[\s\t]*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Monta CSV com cabeçalho estável e células escapadas/anti-fórmula. */
export function buildCsv(header: readonly string[], rows: string[][]): string {
  const lines = [header.join(';'), ...rows.map((row) => row.map(csvCell).join(';'))];
  return `\uFEFF${lines.join('\r\n')}`;
}

/** Nome de arquivo datado: `<prefixo>-AAAA-MM-DD.csv`. */
export function datedCsvFilename(prefix: string, now: Date): string {
  return `${prefix}-${now.toISOString().slice(0, 10)}.csv`;
}

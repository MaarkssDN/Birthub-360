/**
 * Núcleo puro de CSV (sem `node:stream`) — roda no navegador e no servidor.
 * Extraído de `csv.parser.ts` (Agente 28 — Milo) para a etapa 1 da importação
 * nativa: o mapeamento/prévia acontecem no navegador do cliente (LGPD: a
 * planilha não sobe crua), e o servidor revalida o lote já mapeado.
 */

/**
 * Parser de linha CSV compatível com RFC 4180 (suporta campos entre aspas, delimitadores
 * internos e aspas escapadas `""`).
 */
export function parseCsvLine(line: string, delimiter = ','): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' && current.length === 0) {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      fields.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  fields.push(current.trim());
  return fields;
}

export function hasUnclosedQuotes(fragment: string): boolean {
  let inQuotes = false;
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (ch === '"') {
      if (inQuotes && i + 1 < fragment.length && fragment[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    }
  }
  return inQuotes;
}

export const CSV_DELIMITER_CANDIDATES = [';', ',', '\t', '|'] as const;

/**
 * Detecção própria de delimitador (decisão Marcelo 2026-12-11: biblioteca
 * mantida só de leitura se faltar parser — aqui não falta). Conta ocorrências
 * fora de aspas nas primeiras linhas não vazias e escolhe o candidato com
 * contagem consistente > 0; empate resolve pela ordem dos candidatos
 * (`;` primeiro: Excel PT-BR). Sem candidato, assume `,`.
 */
export function detectCsvDelimiter(sample: string): string {
  // Linhas lógicas: quebra dentro de aspas não conta como linha nova,
  // senão um campo multilinha zera a consistência do delimitador certo.
  const logical: string[] = [];
  let pending = '';
  for (const piece of sample.replace(/^\uFEFF/, '').split('\n')) {
    pending = pending ? `${pending}\n${piece}` : piece;
    if (hasUnclosedQuotes(pending)) continue;
    logical.push(pending);
    pending = '';
    if (logical.length >= 5) break;
  }
  if (pending && logical.length < 5) logical.push(pending);
  const lines = logical.filter((line) => line.trim().length > 0).slice(0, 5);
  if (lines.length === 0) return ',';

  let best = ',';
  let bestScore = 0;
  for (const candidate of CSV_DELIMITER_CANDIDATES) {
    const counts = lines.map((line) => parseCsvLine(line, candidate).length - 1);
    const min = Math.min(...counts);
    if (min <= 0) continue;
    // Consistência entre linhas pesa mais que volume bruto.
    const score = min * 100 - (Math.max(...counts) - min);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

export interface ParsedCsvTable {
  headers: string[];
  /** Linhas de dados como arrays alinhados aos headers (extras descartados, faltantes ''). */
  rows: string[][];
  delimiter: string;
}

/**
 * Parse de texto CSV completo (navegador). Respeita quebra de linha dentro de
 * campo entre aspas, BOM e CRLF. Cabeçalhos duplicados/vazios são renomeados
 * (`nome (2)`, `col_N`) para o mapeamento nunca colidir em silêncio.
 */
export function parseCsvText(text: string, delimiter?: string): ParsedCsvTable {
  const clean = text.replace(/^\uFEFF/, '');
  const usedDelimiter = delimiter ?? detectCsvDelimiter(clean);

  const rawLines: string[] = [];
  let buffer = '';
  for (const piece of clean.split('\n')) {
    buffer = buffer ? `${buffer}\n${piece}` : piece;
    if (hasUnclosedQuotes(buffer)) continue;
    rawLines.push(buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer);
    buffer = '';
  }
  if (buffer) rawLines.push(buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer);

  const nonEmpty = rawLines.filter((line) => line.trim().length > 0);
  if (nonEmpty.length === 0) return { headers: [], rows: [], delimiter: usedDelimiter };

  const seen = new Map<string, number>();
  const headers = parseCsvLine(nonEmpty[0], usedDelimiter).map((header, idx) => {
    const base = header || `col_${idx + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} (${count})` : base;
  });

  const rows = nonEmpty.slice(1).map((line) => {
    const values = parseCsvLine(line, usedDelimiter);
    return headers.map((_, idx) => values[idx] ?? '');
  });

  return { headers, rows, delimiter: usedDelimiter };
}

/**
 * Decodifica bytes de planilha CSV: UTF-8 estrito primeiro; se falhar
 * (CSV antigo do Excel PT-BR), Windows-1252. Nunca lança por encoding.
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

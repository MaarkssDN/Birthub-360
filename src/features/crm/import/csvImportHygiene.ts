/**
 * N84 — Importação CSV com higienização (48 Jade · deduplicação/higienização de CRM).
 *
 * Núcleo puro e testável: recebe o texto do CSV e devolve linhas limpas prontas
 * para o importador persistir, duplicatas (intra-arquivo e contra existentes do
 * mesmo tenant) e o relatório de erros por linha — sem ecoar PII no relatório.
 *
 * Por que existe: a exportação CSV de leads já existe (`exportLeadsCsv`,
 * delimitador ";") e a deduplicação já existe (`deduplication/dedup.service.ts`),
 * mas nada lê a planilha de volta. Sem esta camada, cada importação manual
 * reintroduz e-mail/telefone/documento sujos e duplicatas que a Jade depois
 * precisa mesclar no banco.
 *
 * Fora deste núcleo (handoff 28/40/41): upload/tela, persistência, fila e a
 * decisão de atualizar-vs-ignorar duplicata contra existente.
 */

export interface ExistingContactKey {
  id: string;
  organizationId: string;
  email?: string | null;
  phone?: string | null;
  document?: string | null;
}

export interface CsvImportInput {
  organizationId: string;
  csvText: string;
  /** Contatos já cadastrados; entradas de outro tenant são ignoradas e contadas. */
  existingContacts?: ExistingContactKey[];
  /** Teto de linhas de dados (proteção de borda). Padrão: 5000. */
  maxRows?: number;
  /** Origem aplicada quando a planilha não traz coluna de origem. */
  defaultSource?: string;
}

export interface CleanLeadImportRow {
  /** Linha no arquivo (1 = cabeçalho), para o usuário achar a origem. */
  line: number;
  organizationId: string;
  name: string;
  email: string | null;
  /** Telefone BR em E.164 (+55DDDNUMERO). */
  phone: string | null;
  /** CPF (11) ou CNPJ (14), só dígitos, DV válido. */
  document: string | null;
  company: string | null;
  role: string | null;
  source: string;
  notes: string | null;
  /** Colunas não reconhecidas, preservadas para o de-para do importador. */
  extra: Record<string, string>;
}

export type CsvImportErrorCode =
  | 'NOME_AUSENTE'
  | 'SEM_CONTATO'
  | 'EMAIL_INVALIDO'
  | 'TELEFONE_INVALIDO'
  | 'DOCUMENTO_INVALIDO'
  | 'COLUNAS_DIVERGENTES';

export interface CsvImportRowError {
  line: number;
  field: string;
  code: CsvImportErrorCode;
  message: string;
}

export interface CsvImportDuplicate {
  line: number;
  matchedBy: 'email' | 'phone' | 'document';
  /** Chave mascarada — o relatório nunca ecoa o dado pessoal inteiro. */
  maskedKey: string;
  /** Linha mantida no arquivo, ou null quando casou com existente. */
  keptLine: number | null;
  existingContactId: string | null;
  /** Campos vazios da linha mantida preenchidos a partir da duplicata. */
  mergedFields: string[];
}

export interface CsvImportResult {
  organizationId: string;
  delimiter: string;
  recognizedHeaders: string[];
  unknownHeaders: string[];
  accepted: CleanLeadImportRow[];
  duplicates: CsvImportDuplicate[];
  rejected: Array<{ line: number; errors: CsvImportRowError[] }>;
  report: {
    totalDataRows: number;
    accepted: number;
    duplicatesInFile: number;
    duplicatesExisting: number;
    rejected: number;
    emptyLines: number;
    crossTenantExistingIgnored: number;
    mergedFieldCount: number;
  };
}

export class CsvImportError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CsvImportError';
    this.code = code;
  }
}

const DEFAULT_MAX_ROWS = 5000;

type CanonicalField =
  | 'name'
  | 'email'
  | 'phone'
  | 'document'
  | 'company'
  | 'role'
  | 'source'
  | 'notes';

const HEADER_ALIASES: Record<string, CanonicalField> = {
  nome: 'name',
  nomecompleto: 'name',
  name: 'name',
  contato: 'name',
  lead: 'name',
  email: 'email',
  mail: 'email',
  telefone: 'phone',
  fone: 'phone',
  celular: 'phone',
  whatsapp: 'phone',
  phone: 'phone',
  documento: 'document',
  cpf: 'document',
  cnpj: 'document',
  cpfcnpj: 'document',
  document: 'document',
  empresa: 'company',
  organizacao: 'company',
  company: 'company',
  cargo: 'role',
  funcao: 'role',
  role: 'role',
  jobtitle: 'role',
  origem: 'source',
  fonte: 'source',
  source: 'source',
  observacoes: 'notes',
  observacao: 'notes',
  notas: 'notes',
  notes: 'notes',
};

/** Remove invisíveis/BOM, normaliza fullwidth (NFKC) e colapsa espaços. */
export function cleanCsvCell(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Anti formula-injection: célula de texto começando com =, +, - ou @ vira
 * fórmula quando a planilha é reaberta/exportada. Prefixa apóstrofo.
 */
function neutralizeFormula(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function normalizeHeaderKey(raw: string): string {
  return cleanCsvCell(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function detectDelimiter(headerLine: string): string {
  const candidates = [';', ',', '\t'];
  let best = ';';
  let bestCount = -1;
  for (const candidate of candidates) {
    let count = 0;
    let inQuotes = false;
    for (const ch of headerLine) {
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === candidate && !inQuotes) count += 1;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Parser CSV (aspas, "" escapado, delimitador/quebra dentro de aspas, CRLF). */
function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === '') {
      inQuotes = true;
      cell = '';
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (inQuotes) {
    throw new CsvImportError('ASPAS_NAO_FECHADAS', 'CSV com aspas não fechadas; corrija o arquivo e tente de novo.');
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function cleanImportEmail(raw: string): string | null {
  let value = cleanCsvCell(raw).toLowerCase();
  const angle = value.match(/<([^<>]+)>/);
  if (angle) value = angle[1].trim();
  value = value.replace(/^mailto:/, '').split(/[?#]/)[0].trim();
  value = value.replace(/^[("'<]+|[)"'>.,;]+$/g, '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return null;
  return value;
}

export function cleanImportPhoneBr(raw: string): string | null {
  let digits = cleanCsvCell(raw).replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  // Celular (11 dígitos) começa com 9; fixo (10) não pode começar com 0/1.
  if (digits.length === 11 && digits[2] !== '9') return null;
  if (digits.length === 10 && (digits[2] === '0' || digits[2] === '1')) return null;
  if (/^(\d)\1+$/.test(digits)) return null;
  return `+55${digits}`;
}

function documentCheckDigitsValid(digits: string): boolean {
  if (/^(\d)\1+$/.test(digits)) return false;
  const calc = (base: string, weights: number[]): number => {
    const sum = weights.reduce((acc, w, i) => acc + Number(base[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  if (digits.length === 11) {
    const d1 = calc(digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = calc(digits, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    return d1 === Number(digits[9]) && d2 === Number(digits[10]);
  }
  if (digits.length === 14) {
    const d1 = calc(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = calc(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return d1 === Number(digits[12]) && d2 === Number(digits[13]);
  }
  return false;
}

export function cleanImportDocument(raw: string): string | null {
  let digits = cleanCsvCell(raw).replace(/\D/g, '');
  // Célula numérica de planilha derruba o zero à esquerda: repõe e confere o DV.
  if (digits.length === 10) digits = `0${digits}`;
  if (digits.length === 13) digits = `0${digits}`;
  if (digits.length !== 11 && digits.length !== 14) return null;
  return documentCheckDigitsValid(digits) ? digits : null;
}

function maskKey(matchedBy: CsvImportDuplicate['matchedBy'], key: string): string {
  if (matchedBy === 'email') {
    const [user, domain] = key.split('@');
    return `${user.slice(0, 1)}***@${domain ?? ''}`;
  }
  if (matchedBy === 'phone') return `***${key.slice(-4)}`;
  return `***${key.slice(-2)}`;
}

const MERGEABLE_FIELDS = ['company', 'role', 'notes', 'email', 'phone', 'document'] as const;

export function parseCsvLeadImport(input: CsvImportInput): CsvImportResult {
  const organizationId = cleanCsvCell(input.organizationId ?? '');
  if (!organizationId) {
    throw new CsvImportError('TENANT_AUSENTE', 'organizationId é obrigatório: importação nunca roda sem tenant.');
  }
  const maxRows = input.maxRows ?? DEFAULT_MAX_ROWS;
  if (!Number.isInteger(maxRows) || maxRows < 1) {
    throw new CsvImportError('LIMITE_INVALIDO', 'maxRows deve ser um inteiro positivo.');
  }
  const text = input.csvText ?? '';
  if (!cleanCsvCell(text)) {
    throw new CsvImportError('CSV_VAZIO', 'Arquivo CSV vazio.');
  }

  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
  const delimiter = detectDelimiter(firstLine);
  const rows = parseCsvRows(text, delimiter);
  const headerRow = rows[0] ?? [];

  const columnField: Array<CanonicalField | null> = [];
  const recognizedHeaders: string[] = [];
  const unknownHeaders: string[] = [];
  const seenFields = new Set<CanonicalField>();
  for (const rawHeader of headerRow) {
    const header = cleanCsvCell(rawHeader);
    const field = HEADER_ALIASES[normalizeHeaderKey(header)] ?? null;
    // Coluna repetida do mesmo campo vira extra, nunca sobrescreve a primeira.
    if (field && !seenFields.has(field)) {
      seenFields.add(field);
      columnField.push(field);
      recognizedHeaders.push(header);
    } else {
      columnField.push(null);
      if (header) unknownHeaders.push(header);
    }
  }
  if (!seenFields.has('name')) {
    throw new CsvImportError('SEM_COLUNA_NOME', 'CSV sem coluna de nome reconhecida (nome/name/contato).');
  }
  if (!seenFields.has('email') && !seenFields.has('phone')) {
    throw new CsvImportError('SEM_COLUNA_CONTATO', 'CSV sem coluna de e-mail ou telefone reconhecida.');
  }

  const dataRows = rows.slice(1);
  if (dataRows.length > maxRows) {
    throw new CsvImportError(
      'LIMITE_EXCEDIDO',
      `CSV com ${dataRows.length} linhas passa do limite de ${maxRows}; divida o arquivo.`,
    );
  }

  // Chaves de existentes, só do mesmo tenant.
  const existingByKey = new Map<string, { id: string; matchedBy: CsvImportDuplicate['matchedBy'] }>();
  let crossTenantExistingIgnored = 0;
  for (const existing of input.existingContacts ?? []) {
    if (cleanCsvCell(existing.organizationId ?? '') !== organizationId) {
      crossTenantExistingIgnored += 1;
      continue;
    }
    const email = existing.email ? cleanImportEmail(existing.email) : null;
    const phone = existing.phone ? cleanImportPhoneBr(existing.phone) : null;
    const document = existing.document ? cleanImportDocument(existing.document) : null;
    if (email && !existingByKey.has(`email:${email}`)) {
      existingByKey.set(`email:${email}`, { id: existing.id, matchedBy: 'email' });
    }
    if (phone && !existingByKey.has(`phone:${phone}`)) {
      existingByKey.set(`phone:${phone}`, { id: existing.id, matchedBy: 'phone' });
    }
    if (document && !existingByKey.has(`document:${document}`)) {
      existingByKey.set(`document:${document}`, { id: existing.id, matchedBy: 'document' });
    }
  }

  const accepted: CleanLeadImportRow[] = [];
  const duplicates: CsvImportDuplicate[] = [];
  const rejected: CsvImportResult['rejected'] = [];
  const keptByKey = new Map<string, CleanLeadImportRow>();
  let emptyLines = 0;
  let mergedFieldCount = 0;

  dataRows.forEach((cells, index) => {
    const line = index + 2;
    if (cells.every((cell) => cleanCsvCell(cell) === '')) {
      emptyLines += 1;
      return;
    }
    const errors: CsvImportRowError[] = [];
    if (cells.length !== headerRow.length) {
      errors.push({
        line,
        field: 'linha',
        code: 'COLUNAS_DIVERGENTES',
        message: `Linha com ${cells.length} colunas; o cabeçalho tem ${headerRow.length}.`,
      });
      rejected.push({ line, errors });
      return;
    }

    const raw: Partial<Record<CanonicalField, string>> = {};
    const extra: Record<string, string> = {};
    cells.forEach((cell, col) => {
      const field = columnField[col];
      const value = cleanCsvCell(cell);
      if (field) raw[field] = value;
      else if (value) extra[cleanCsvCell(headerRow[col]) || `coluna_${col + 1}`] = neutralizeFormula(value);
    });

    const name = neutralizeFormula(raw.name ?? '');
    if (!name) {
      errors.push({ line, field: 'name', code: 'NOME_AUSENTE', message: 'Nome vazio.' });
    }

    let email: string | null = null;
    if (raw.email) {
      email = cleanImportEmail(raw.email);
      if (!email) errors.push({ line, field: 'email', code: 'EMAIL_INVALIDO', message: 'E-mail inválido.' });
    }
    let phone: string | null = null;
    if (raw.phone) {
      phone = cleanImportPhoneBr(raw.phone);
      if (!phone) {
        errors.push({ line, field: 'phone', code: 'TELEFONE_INVALIDO', message: 'Telefone inválido (esperado DDD + número BR).' });
      }
    }
    let document: string | null = null;
    if (raw.document) {
      document = cleanImportDocument(raw.document);
      if (!document) {
        errors.push({ line, field: 'document', code: 'DOCUMENTO_INVALIDO', message: 'CPF/CNPJ inválido (dígito verificador não confere).' });
      }
    }
    if (!raw.email && !raw.phone) {
      errors.push({ line, field: 'contato', code: 'SEM_CONTATO', message: 'Sem e-mail e sem telefone.' });
    }
    if (errors.length > 0) {
      rejected.push({ line, errors });
      return;
    }

    const candidate: CleanLeadImportRow = {
      line,
      organizationId,
      name,
      email,
      phone,
      document,
      company: raw.company ? neutralizeFormula(raw.company) : null,
      role: raw.role ? neutralizeFormula(raw.role) : null,
      source: raw.source ? neutralizeFormula(raw.source) : (input.defaultSource ?? 'importacao-csv'),
      notes: raw.notes ? neutralizeFormula(raw.notes) : null,
      extra,
    };

    const keys: Array<{ matchedBy: CsvImportDuplicate['matchedBy']; key: string }> = [];
    if (email) keys.push({ matchedBy: 'email', key: email });
    if (phone) keys.push({ matchedBy: 'phone', key: phone });
    if (document) keys.push({ matchedBy: 'document', key: document });

    // 1) Duplicata contra existente do tenant: não entra, decisão é do importador.
    for (const { matchedBy, key } of keys) {
      const existing = existingByKey.get(`${matchedBy}:${key}`);
      if (existing) {
        duplicates.push({
          line,
          matchedBy,
          maskedKey: maskKey(matchedBy, key),
          keptLine: null,
          existingContactId: existing.id,
          mergedFields: [],
        });
        return;
      }
    }

    // 2) Duplicata intra-arquivo: a primeira vence; campos vazios dela são
    //    preenchidos pela duplicata (mesclagem registrada, sem sobrescrever).
    for (const { matchedBy, key } of keys) {
      const kept = keptByKey.get(`${matchedBy}:${key}`);
      if (kept) {
        const mergedFields: string[] = [];
        for (const field of MERGEABLE_FIELDS) {
          if (!kept[field] && candidate[field]) {
            kept[field] = candidate[field];
            mergedFields.push(field);
            keptByKey.set(`${field}:${candidate[field]}`, kept);
          }
        }
        for (const [extraKey, extraValue] of Object.entries(candidate.extra)) {
          if (!kept.extra[extraKey]) {
            kept.extra[extraKey] = extraValue;
            mergedFields.push(`extra:${extraKey}`);
          }
        }
        mergedFieldCount += mergedFields.length;
        duplicates.push({
          line,
          matchedBy,
          maskedKey: maskKey(matchedBy, key),
          keptLine: kept.line,
          existingContactId: null,
          mergedFields,
        });
        return;
      }
    }

    accepted.push(candidate);
    for (const { matchedBy, key } of keys) keptByKey.set(`${matchedBy}:${key}`, candidate);
  });

  return {
    organizationId,
    delimiter,
    recognizedHeaders,
    unknownHeaders,
    accepted,
    duplicates,
    rejected,
    report: {
      totalDataRows: dataRows.length - emptyLines,
      accepted: accepted.length,
      duplicatesInFile: duplicates.filter((d) => d.keptLine !== null).length,
      duplicatesExisting: duplicates.filter((d) => d.existingContactId !== null).length,
      rejected: rejected.length,
      emptyLines,
      crossTenantExistingIgnored,
      mergedFieldCount,
    },
  };
}

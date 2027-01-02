/**
 * Contrato compartilhado da importação CSV nativa (etapa 1 — Lead + Contato).
 *
 * Decisões do Marcelo (2026-12-12): CSV agora, XLSX 2ª etapa, XLS legado
 * adiado; duplicidades ignorar/atualizar/revisão manual (padrão ignorar com
 * relatório, atualização com prévia); mapeamento/pré-visualização/validação
 * por linha/duplicidades/lotes/progresso/relatório de erros/histórico/
 * reprocessamento/reversão controlada quando possível/isolamento por org.
 *
 * Este módulo é puro (navegador + servidor): template de colunas, sugestão de
 * mapeamento PT-BR, normalização e validação por linha. O servidor repete a
 * validação — nunca confia no cliente.
 */

export type CsvImportTarget = 'lead' | 'contact';
export type CsvDuplicatePolicy = 'ignore' | 'update' | 'manual_review';

export const CSV_IMPORT_MAX_ROWS = 5000;
export const CSV_IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface CsvImportField {
  key: CsvImportFieldKey;
  label: string;
  required: boolean;
  /** Cabeçalhos prováveis (PT-BR/EN) para sugestão automática de mapeamento. */
  suggestedHeaders: string[];
}

export type CsvImportFieldKey =
  | 'name'
  | 'email'
  | 'phone'
  | 'whatsapp'
  | 'role'
  | 'companyName'
  | 'companyCnpj'
  | 'city'
  | 'state'
  | 'source'
  | 'observations';

/**
 * Template único reutilizável para Lead e Contato: no modelo atual Lead não
 * guarda nome/e-mail/telefone — guarda vínculo com Contact + Company, e
 * Contact exige Company. Por isso `companyName` é obrigatório nos dois
 * destinos (empresa é localizada/criada dentro da organização).
 */
export const CSV_IMPORT_FIELDS: CsvImportField[] = [
  {
    key: 'name',
    label: 'Nome do contato',
    required: true,
    suggestedHeaders: ['nome', 'nome completo', 'contato', 'name', 'full name', 'responsavel'],
  },
  {
    key: 'email',
    label: 'E-mail',
    required: false,
    suggestedHeaders: ['email', 'e-mail', 'correio', 'mail'],
  },
  {
    key: 'phone',
    label: 'Telefone',
    required: false,
    suggestedHeaders: ['telefone', 'fone', 'celular', 'phone', 'tel'],
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    required: false,
    suggestedHeaders: ['whatsapp', 'whats', 'zap'],
  },
  {
    key: 'role',
    label: 'Cargo',
    required: false,
    suggestedHeaders: ['cargo', 'funcao', 'role', 'job title'],
  },
  {
    key: 'companyName',
    label: 'Empresa',
    required: true,
    suggestedHeaders: ['empresa', 'razao social', 'nome fantasia', 'company', 'organizacao'],
  },
  {
    key: 'companyCnpj',
    label: 'CNPJ da empresa',
    required: false,
    suggestedHeaders: ['cnpj', 'documento', 'cpf/cnpj'],
  },
  { key: 'city', label: 'Cidade', required: false, suggestedHeaders: ['cidade', 'city'] },
  { key: 'state', label: 'UF', required: false, suggestedHeaders: ['uf', 'estado', 'state'] },
  {
    key: 'source',
    label: 'Origem',
    required: false,
    suggestedHeaders: ['origem', 'fonte', 'source', 'canal'],
  },
  {
    key: 'observations',
    label: 'Observações',
    required: false,
    suggestedHeaders: ['observacoes', 'obs', 'notas', 'notes'],
  },
];

export type CsvImportRowInput = Partial<Record<CsvImportFieldKey, string>>;

export interface CsvImportRowError {
  rowNumber: number;
  field?: CsvImportFieldKey;
  message: string;
}

export interface NormalizedCsvImportRow {
  rowNumber: number;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  role: string | null;
  companyName: string;
  companyCnpj: string | null;
  city: string | null;
  state: string | null;
  source: string | null;
  observations: string | null;
  /** Chave de duplicidade dentro do lote/tenant: e-mail, senão telefone, senão nome+empresa. */
  dedupKey: string;
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeHeaderForMatch(header: string): string {
  return stripAccents(header).toLowerCase().trim().replace(/\s+/g, ' ');
}

/** Sugere mapeamento campo → índice de coluna a partir dos cabeçalhos. */
export function suggestColumnMapping(
  headers: string[],
): Partial<Record<CsvImportFieldKey, number>> {
  const normalized = headers.map(normalizeHeaderForMatch);
  const mapping: Partial<Record<CsvImportFieldKey, number>> = {};
  const used = new Set<number>();

  for (const field of CSV_IMPORT_FIELDS) {
    const suggestions = field.suggestedHeaders.map(normalizeHeaderForMatch);
    // Casamento exato primeiro; depois "cabeçalho contém sugestão".
    let idx = normalized.findIndex((h, i) => !used.has(i) && suggestions.includes(h));
    if (idx === -1) {
      idx = normalized.findIndex(
        (h, i) => !used.has(i) && suggestions.some((s) => s.length >= 3 && h.includes(s)),
      );
    }
    if (idx !== -1) {
      mapping[field.key] = idx;
      used.add(idx);
    }
  }
  return mapping;
}

export function normalizeEmail(raw: string | undefined): string | null {
  const email = (raw ?? '').trim().toLowerCase();
  return email.length > 0 ? email : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Telefone BR normalizado só com dígitos + DDI 55 quando ausente. */
export function normalizePhoneDigits(raw: string | undefined): string | null {
  const digits = (raw ?? '').replace(/\D+/g, '');
  if (digits.length < 10) return null;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function normalizeCnpj(raw: string | undefined): string | null {
  const digits = (raw ?? '').replace(/\D+/g, '');
  return digits.length > 0 ? digits : null;
}

function clean(value: string | undefined, maxLength: number): string | null {
  const trimmed = (value ?? '').trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Valida e normaliza uma linha mapeada. Retorna a linha normalizada ou a
 * lista de erros da linha (sem ecoar valores pessoais nas mensagens).
 */
export function validateCsvImportRow(
  input: CsvImportRowInput,
  rowNumber: number,
): { row: NormalizedCsvImportRow } | { errors: CsvImportRowError[] } {
  const errors: CsvImportRowError[] = [];
  const name = clean(input.name, 200);
  const companyName = clean(input.companyName, 200);
  const email = normalizeEmail(input.email);
  const phone = normalizePhoneDigits(input.phone);
  const whatsapp = normalizePhoneDigits(input.whatsapp);
  const companyCnpj = normalizeCnpj(input.companyCnpj);

  if (!name) errors.push({ rowNumber, field: 'name', message: 'Nome do contato é obrigatório.' });
  if (!companyName)
    errors.push({ rowNumber, field: 'companyName', message: 'Empresa é obrigatória.' });
  if (email && !EMAIL_RE.test(email))
    errors.push({ rowNumber, field: 'email', message: 'E-mail em formato inválido.' });
  if ((input.phone ?? '').trim() && !phone)
    errors.push({ rowNumber, field: 'phone', message: 'Telefone inválido (mínimo DDD + número).' });
  if ((input.whatsapp ?? '').trim() && !whatsapp)
    errors.push({
      rowNumber,
      field: 'whatsapp',
      message: 'WhatsApp inválido (mínimo DDD + número).',
    });
  if (!email && !phone && !whatsapp)
    errors.push({
      rowNumber,
      message: 'Informe ao menos um canal: e-mail, telefone ou WhatsApp.',
    });
  if (companyCnpj && companyCnpj.length !== 14)
    errors.push({ rowNumber, field: 'companyCnpj', message: 'CNPJ deve ter 14 dígitos.' });

  if (errors.length > 0 || !name || !companyName) return { errors };

  const dedupKey = email
    ? `email:${email}`
    : phone
      ? `phone:${phone}`
      : whatsapp
        ? `phone:${whatsapp}`
        : `name:${normalizeHeaderForMatch(name)}|${normalizeHeaderForMatch(companyName)}`;

  return {
    row: {
      rowNumber,
      name,
      email,
      phone,
      whatsapp,
      role: clean(input.role, 120),
      companyName,
      companyCnpj,
      city: clean(input.city, 120),
      state: (() => {
        const uf = clean(input.state, 2);
        return uf && uf.length === 2 ? uf.toUpperCase() : null;
      })(),
      source: clean(input.source, 120),
      observations: clean(input.observations, 2000),
      dedupKey,
    },
  };
}

export interface CsvImportPreview {
  totalRows: number;
  validRows: NormalizedCsvImportRow[];
  errors: CsvImportRowError[];
  /** Linhas válidas cuja chave se repete dentro do próprio lote. */
  duplicateRowNumbers: number[];
}

/** Prévia local (navegador) e revalidação do servidor usam a mesma função. */
export function previewCsvImportRows(rows: CsvImportRowInput[]): CsvImportPreview {
  const validRows: NormalizedCsvImportRow[] = [];
  const errors: CsvImportRowError[] = [];
  const seenKeys = new Map<string, number>();
  const duplicateRowNumbers: number[] = [];

  rows.forEach((input, idx) => {
    const rowNumber = idx + 2; // linha 1 = cabeçalho
    const result = validateCsvImportRow(input, rowNumber);
    if ('errors' in result) {
      errors.push(...result.errors);
      return;
    }
    if (seenKeys.has(result.row.dedupKey)) duplicateRowNumbers.push(rowNumber);
    else seenKeys.set(result.row.dedupKey, rowNumber);
    validRows.push(result.row);
  });

  return { totalRows: rows.length, validRows, errors, duplicateRowNumbers };
}

/** Sanitiza célula de relatório baixável contra fórmula (CSV injection). */
export function sanitizeReportCell(value: unknown): string {
  const text = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

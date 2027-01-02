/**
 * Higienização em lote de contatos importados (Agente 28 — Milo).
 *
 * Normaliza cabeçalhos PT-BR/EN por alias, e-mail, telefone brasileiro e
 * nome/empresa, devolvendo motivos de rejeição por linha em vez de gravar
 * dado sujo ou descartar em silêncio. Pensado para plugar no `validateRow`
 * de `processTenantCsvImport` ou rodar como prévia (dry-run) da importação.
 */

export interface SanitizedContact {
  nome: string;
  email: string;
  telefone: string;
  empresa: string;
}

export interface HygieneResult {
  contact: SanitizedContact;
  /** Vazio = linha aceita. */
  reasons: string[];
}

const HEADER_ALIASES: Record<keyof SanitizedContact, string[]> = {
  nome: ['nome', 'name', 'nome_completo', 'contato', 'cliente', 'lead'],
  email: ['email', 'e_mail', 'mail', 'correio_eletronico'],
  telefone: ['telefone', 'phone', 'celular', 'whatsapp', 'fone', 'mobile', 'tel'],
  empresa: ['empresa', 'company', 'organizacao', 'organization', 'companhia'],
};

/** `E-mail`/`Nome Completo`/`Organização` → `e_mail`/`nome_completo`/`organizacao`. */
export function normalizeImportHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickField(record: Record<string, string>, field: keyof SanitizedContact): string {
  const aliases = new Set(HEADER_ALIASES[field]);
  for (const [header, value] of Object.entries(record)) {
    if (aliases.has(normalizeImportHeader(header))) {
      return value ?? '';
    }
  }
  return '';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Trim + caixa baixa; retorna '' se vazio. Validade é conferida no sanitize. */
export function normalizeEmail(value: string): string {
  return value.trim().toLocaleLowerCase('pt-BR');
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(normalizeEmail(value));
}

/**
 * Telefone brasileiro → `+55DDDNUMERO` (só dígitos com +55).
 * Aceita com/sem código do país, máscara, DDD entre parênteses.
 * Retorna '' quando não há dígitos suficientes para um número válido.
 */
export function normalizePhoneBR(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0055')) digits = digits.slice(4);
  else if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) return '';
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return '';
  // Celular (11 dígitos) começa com 9 após o DDD; fixo (10) com 2-5.
  if (digits.length === 11 && digits[2] !== '9') return '';
  if (digits.length === 10 && !'2345'.includes(digits[2])) return '';
  return `+55${digits}`;
}

function collapseSpaces(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/**
 * Higieniza um registro bruto de contato. Nome é obrigatório; ao menos um
 * canal válido (e-mail ou telefone) é exigido; canal presente mas inválido
 * rejeita a linha com motivo — nunca é gravado pela metade em silêncio.
 */
export function sanitizeContactRecord(record: Record<string, string>): HygieneResult {
  const reasons: string[] = [];

  const nome = collapseSpaces(pickField(record, 'nome'));
  if (!nome) reasons.push('nome obrigatório');

  const emailRaw = pickField(record, 'email');
  const email = normalizeEmail(emailRaw);
  if (email && !isValidEmail(email)) reasons.push(`email inválido: ${emailRaw.trim()}`);

  const telefoneRaw = pickField(record, 'telefone');
  const telefone = telefoneRaw.trim() ? normalizePhoneBR(telefoneRaw) : '';
  if (telefoneRaw.trim() && !telefone) {
    reasons.push(`telefone inválido: ${telefoneRaw.trim()}`);
  }

  if (!email && !telefoneRaw.trim()) {
    reasons.push('informe email ou telefone');
  }

  const empresa = collapseSpaces(pickField(record, 'empresa'));

  return {
    contact: { nome, email: isValidEmail(email) ? email : '', telefone, empresa },
    reasons,
  };
}

/**
 * Adaptador para `validateRow` do processTenantCsvImport: rejeita com os
 * motivos da higienização. Use `sanitizeContactRecord` direto quando também
 * precisar dos valores normalizados para persistir.
 */
export function validateContactRow(row: { record: Record<string, string> }): string[] {
  return sanitizeContactRecord(row.record).reasons;
}

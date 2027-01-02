/**
 * Correção estruturada self-service (LGPD art. 18, III).
 *
 * Hoje CORRECTION cai em IN_PROGRESS com texto livre cifrado para o DPO.
 * Aqui o titular pede campo a campo, só dentro de uma allowlist:
 *
 * - campo fora da allowlist (ou sensível: documento, senha, ids internos,
 *   tenant) → rejeição fail-closed da solicitação inteira, sem aplicar nada;
 * - campo de identidade (e-mail/telefone) NUNCA é auto-aplicável: trocar o
 *   canal de contato sem reverificação permitiria sequestrar a identidade
 *   do titular — vai para MANUAL_REVIEW com `requiresReverification`;
 * - campo descritivo (nome de exibição, cargo, empresa) pode ser
 *   AUTO_APPLICABLE após a verificação de identidade já feita no /verify.
 *
 * A aplicação real (campo → coluna do Contact) é do dono do service/CRM;
 * este módulo só valida, normaliza e produz o plano auditável — sem PII em
 * erro/log: mensagens citam só o NOME do campo, nunca o valor.
 */

export const CORRECTION_FIELDS = [
  'displayName',
  'jobTitle',
  'companyName',
  'email',
  'phone',
] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];

/** Campos que identificam/contatam o titular: revisão manual + reverificação. */
const IDENTITY_FIELDS: ReadonlySet<CorrectionField> = new Set(['email', 'phone']);

const MAX_VALUE_LENGTH = 160;
const MAX_CHANGES = CORRECTION_FIELDS.length;

export interface CorrectionChangeInput {
  field: string;
  newValue: string;
}

export interface PlannedCorrectionChange {
  field: CorrectionField;
  /** Valor normalizado (trim; e-mail em minúsculas; telefone só dígitos/+). */
  newValue: string;
  disposition: 'AUTO_APPLICABLE' | 'MANUAL_REVIEW';
  requiresReverification: boolean;
}

export type CorrectionPlan =
  | {
      ok: true;
      changes: PlannedCorrectionChange[];
      /** true se algum campo exige reverificação antes de aplicar. */
      requiresReverification: boolean;
      /** true se todos os campos podem ser aplicados sem DPO. */
      fullyAutoApplicable: boolean;
    }
  | { ok: false; errors: string[] };

function normalize(field: CorrectionField, raw: string): string {
  const trimmed = raw.trim();
  if (field === 'email') return trimmed.toLowerCase();
  if (field === 'phone') return trimmed.replace(/[^\d+]/g, '');
  return trimmed.replace(/\s+/g, ' ');
}

function isValidValue(field: CorrectionField, value: string): boolean {
  if (value.length === 0 || value.length > MAX_VALUE_LENGTH) return false;
  if (field === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (field === 'phone') return /^\+?\d{8,15}$/.test(value);
  return true;
}

export function planCorrection(input: {
  changes: CorrectionChangeInput[];
  /** Justificativa opcional do titular (texto livre, máx. 500) — nunca ecoada em erro. */
  justification?: string;
}): CorrectionPlan {
  const errors: string[] = [];
  const changes = Array.isArray(input?.changes) ? input.changes : [];

  if (changes.length === 0) errors.push('correction: nenhuma alteração informada');
  if (changes.length > MAX_CHANGES) errors.push('correction: alterações demais');
  if ((input?.justification ?? '').length > 500) {
    errors.push('correction: justificativa longa demais');
  }

  const seen = new Set<string>();
  const planned: PlannedCorrectionChange[] = [];

  for (const change of changes) {
    const field = change?.field;
    if (typeof field !== 'string' || !(CORRECTION_FIELDS as readonly string[]).includes(field)) {
      // Fail-closed sem ecoar o valor: só o nome do campo recusado.
      errors.push(`correction: campo não permitido: ${String(field).slice(0, 40)}`);
      continue;
    }
    if (seen.has(field)) {
      errors.push(`correction: campo duplicado: ${field}`);
      continue;
    }
    seen.add(field);

    const typedField = field as CorrectionField;
    const newValue = normalize(typedField, String(change.newValue ?? ''));
    if (!isValidValue(typedField, newValue)) {
      errors.push(`correction: valor inválido para o campo: ${field}`);
      continue;
    }

    const identity = IDENTITY_FIELDS.has(typedField);
    planned.push({
      field: typedField,
      newValue,
      disposition: identity ? 'MANUAL_REVIEW' : 'AUTO_APPLICABLE',
      requiresReverification: identity,
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    changes: planned,
    requiresReverification: planned.some((c) => c.requiresReverification),
    fullyAutoApplicable: planned.every((c) => c.disposition === 'AUTO_APPLICABLE'),
  };
}

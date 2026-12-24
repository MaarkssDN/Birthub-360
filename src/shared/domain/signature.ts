/**
 * CYC-006 (onda 28) — assinatura eletrônica de documento comercial. Decisão de produto já
 * documentada em `prisma/schema.prisma` (comentário de `CrmDocumentSignatureRequest`): provedor
 * real é a Assinatura Eletrônica gov.br, mas o schema (e este domínio) ficam agnósticos de
 * propósito — `provider` é texto livre, nunca um enum fechado.
 *
 * O único portão de decisão real que este módulo cobre: uma atualização de status de um provedor
 * de assinatura chega por webhook, potencialmente fora de ordem ou reentregue (mesmo risco de
 * qualquer webhook externo) — `isValidSignatureTransition` garante que um evento atrasado
 * ("Sent" chegando depois de "Signed" já aplicado) nunca reverte um estado terminal, e que uma
 * transição nunca pula para um estado que o fluxo real de assinatura não permite.
 *
 * Movido de `src/features/cadence/domain/signature.ts` para `src/shared/domain/` (dependency-
 * cruiser ITEM-13): módulo puro (zero imports), consumido por `cadence` (application/infra) e por
 * `integrations/signature` (webhook de status). Conteúdo idêntico ao original — só a localização
 * mudou.
 */

export type SignatureStatus =
  | 'created'
  | 'sent'
  | 'viewed'
  | 'signed'
  | 'declined'
  | 'expired'
  | 'cancelled';

const TERMINAL_STATUSES = new Set<SignatureStatus>(['signed', 'declined', 'expired', 'cancelled']);

const SIGNATURE_STATUSES = new Set<SignatureStatus>([
  'created',
  'sent',
  'viewed',
  'signed',
  'declined',
  'expired',
  'cancelled',
]);

/**
 * FIX-CRM-RECEITA-28 — cópia de PDF/planilha/página ou eco de webhook traz campo em largura
 * total ou com zero-width: NFKC dobra fullwidth/NBSP para ASCII e os invisíveis saem, para a
 * variante casar a forma limpa em vez de consultar/gravar fantasma.
 */
export function cleanSignatureCopyText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Status do domínio na forma limpa, ou `null` fora do domínio/só-invisível. */
export function normalizeSignatureStatus(value: unknown): SignatureStatus | null {
  if (typeof value !== 'string') return null;
  const cleaned = cleanSignatureCopyText(value).toLowerCase();
  return SIGNATURE_STATUSES.has(cleaned as SignatureStatus) ? (cleaned as SignatureStatus) : null;
}

/** Transições permitidas do fluxo real de assinatura eletrônica — nunca a partir de um estado terminal. */
const ALLOWED_TRANSITIONS: Record<SignatureStatus, SignatureStatus[]> = {
  created: ['sent', 'cancelled'],
  sent: ['viewed', 'signed', 'declined', 'expired', 'cancelled'],
  viewed: ['signed', 'declined', 'expired', 'cancelled'],
  signed: [],
  declined: [],
  expired: [],
  cancelled: [],
};

/** Único portão de decisão: `false` significa "ignore esta atualização silenciosamente" — nunca "aplique mesmo assim". */
export function isValidSignatureTransition(
  current: SignatureStatus,
  next: SignatureStatus,
): boolean {
  const cleanCurrent = normalizeSignatureStatus(current);
  const cleanNext = normalizeSignatureStatus(next);
  if (!cleanCurrent || !cleanNext) return false;
  if (TERMINAL_STATUSES.has(cleanCurrent)) return false;
  return ALLOWED_TRANSITIONS[cleanCurrent].includes(cleanNext);
}

export interface SignatureRequestDraft {
  organizationId: string;
  documentId: string;
  provider: string;
  signerEmail: string;
  signerName: string | null;
  requestedBy: string | null;
}

/**
 * Monta o rascunho de uma solicitação de assinatura — não valida nada sozinho (o chamador
 * garante que o documento existe e o signerEmail é real, mesmo raciocínio de
 * `buildCalendarEventDraft` em `scheduling.ts`).
 */
export function buildSignatureRequestDraft(input: {
  organizationId: string;
  documentId: string;
  provider: string;
  signerEmail: string;
  signerName?: string | null;
  requestedBy?: string | null;
}): SignatureRequestDraft {
  const signerName = input.signerName ? cleanSignatureCopyText(input.signerName) : '';
  const requestedBy = input.requestedBy ? cleanSignatureCopyText(input.requestedBy) : '';
  return {
    organizationId: cleanSignatureCopyText(input.organizationId),
    documentId: cleanSignatureCopyText(input.documentId),
    provider: cleanSignatureCopyText(input.provider),
    signerEmail: cleanSignatureCopyText(input.signerEmail).toLowerCase(),
    signerName: signerName || null,
    requestedBy: requestedBy || null,
  };
}

import { logger } from '../../../lib/logger.js';
import { toE164BR } from '../../../lib/phone.js';

/**
 * PEND-135 (cluster pós-ONDA-022, 56-Luna/55-Ícaro): consentimento OPT-IN de WhatsApp.
 *
 * Até aqui o canal operava só em modelo opt-out (STOP/SAIR + `OptOutRecord` + janela comercial).
 * A coluna `Contact.aiProcessingConsent` existia no schema sem nenhum caller — este serviço é o
 * caller que faltava, mas para a finalidade correta: consentimento do TITULAR para receber
 * mensagens WhatsApp iniciadas pela empresa (opt-in), distinto do opt-out (supressão) e do
 * consentimento de processamento por IA externa (`aiProcessingConsent`, gate por organização em
 * `shared/services/aiPiiConsent.service.ts`).
 *
 * Onde o estado vive: `Contact.customFields.whatsappOptIn` (JSON — NÃO exige migration; mesmo
 * padrão dos flags `optOut`/`optOutWhatsApp` já usados por `optOutCheck.service.ts`). A prova
 * auditável append-only vai para a cadeia de consentimento (`consentAuditChain`,
 * `lib/security/consentChainService`), como já faz `publicLead.service.ts` — falha da cadeia
 * NUNCA apaga a prova operacional, mas fica visível no log.
 *
 * Regra de bloqueio: envios automatizados/proativos (cadência, follow-up diário, fallback de
 * voz, ações de IA) passam `requireOptInConsent: true` no contexto de `sendWhatsAppMessage` e
 * são bloqueados sem consentimento ativo. Envios manuais pela rota `/send` (operador humano
 * autenticado) não carregam a flag — a política de opt-in para esse caminho é decisão humana
 * pendente (ver relatório PEND-135).
 */

export const WHATSAPP_OPT_IN_TERMS_VERSION = 'wa-optin-v1';
/** purpose da cadeia de auditoria — precisa casar /^[A-Z][A-Z0-9_]{1,63}$/ (consentAuditChain). */
const WHATSAPP_OPT_IN_CHAIN_PURPOSE = 'WHATSAPP_OPT_IN';

const CUSTOM_FIELDS_KEY = 'whatsappOptIn';

/**
 * Artefato de cópia (importação/IA/manual) não é outro tenant/contato/lead:
 * largura total dobra para ASCII (NFKC) e zero-width/BOM/hífen suave somem —
 * sem isso a revogação/consulta do opt-in consultava fantasma e o envio
 * automatizado não enxergava o consentimento real (R626-2). Só-invisível
 * vale como ausente.
 */
function cleanCopyId(value: string | null | undefined): string | null {
  const cleaned = value
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

/** Chaves de `customFields` gravadas na variante contam como a chave limpa. */
function cleanCopyRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const cleaned = cleanCopyId(key);
    if (cleaned && !(cleaned in out)) out[cleaned] = entry;
  }
  return out;
}

function normalizeSubject(subject: WhatsAppConsentSubject): WhatsAppConsentSubject {
  return {
    contactId: cleanCopyId(subject.contactId),
    leadId: cleanCopyId(subject.leadId),
    phoneE164: subject.phoneE164 ? toE164BR(subject.phoneE164) : null,
  };
}

export interface WhatsAppConsentSubject {
  contactId?: string | null;
  leadId?: string | null;
  phoneE164?: string | null;
}

export const WHATSAPP_OPT_IN_SOURCES = [
  'landing_form',
  'verbal_confirmed',
  'whatsapp_inbound',
  'signed_document',
  'checkout',
] as const;
export const WHATSAPP_OPT_IN_CHANNELS = [
  'web_form',
  'whatsapp',
  'phone_call',
  'in_person',
  'email',
] as const;

export interface RecordWhatsAppOptInInput extends WhatsAppConsentSubject {
  /** Fonte da manifestação do TITULAR (allowlist) — 'manual_record' não é prova. */
  source?: string | null;
  /** Canal em que o titular se manifestou (allowlist). */
  channel?: string | null;
  /** Timestamp ISO da manifestação do titular (não o do registro pelo operador). */
  manifestedAt?: string | null;
  /** Versão do texto apresentado ao titular; deve ser a vigente. */
  termsVersion?: string | null;
  grantedByUserId?: string | null;
}

function validEvidence(input: RecordWhatsAppOptInInput): boolean {
  if (!WHATSAPP_OPT_IN_SOURCES.includes(input.source as never)) return false;
  if (!WHATSAPP_OPT_IN_CHANNELS.includes(input.channel as never)) return false;
  if (input.termsVersion && input.termsVersion !== WHATSAPP_OPT_IN_TERMS_VERSION) return false;
  if (!input.manifestedAt) return false;
  const at = Date.parse(input.manifestedAt);
  return Number.isFinite(at) && at <= Date.now();
}

export interface WhatsAppConsentResult {
  recorded: boolean;
  contactId: string | null;
  reason?:
    | 'contact_not_found'
    | 'already_recorded'
    | 'not_found'
    | 'evidence_required'
    | 'audit_chain_failed';
}

interface StoredOptIn {
  grantedAt?: unknown;
  source?: unknown;
  termsVersion?: unknown;
  grantedByUserId?: unknown;
  revokedAt?: unknown;
}

function readOptIn(customFields: unknown): StoredOptIn | null {
  const value = cleanCopyRecord(customFields)[CUSTOM_FIELDS_KEY];
  if (!value || typeof value !== 'object') return null;
  return cleanCopyRecord(value) as StoredOptIn;
}

/** Consentimento ativo = grant registrado e nunca revogado. */
export function isWhatsAppOptInActive(customFields: unknown): boolean {
  const record = readOptIn(customFields);
  if (!record || typeof record.grantedAt !== 'string' || !cleanCopyId(record.grantedAt))
    return false;
  return typeof record.revokedAt !== 'string' || !cleanCopyId(record.revokedAt);
}

/**
 * Resolve o Contact do titular a partir do que o caller tem em mãos. Ordem: contactId explícito
 * → leadId (lead.contactId) → telefone (mesmo matcher cego dos últimos dígitos usado para casar
 * mensagens inbound, `findContactByPhone`). Tudo sempre com `organizationId` no WHERE — nunca
 * resolve contato de outro tenant.
 */
async function resolveContactId(
  rawOrganizationId: string,
  rawSubject: WhatsAppConsentSubject,
): Promise<string | null> {
  const organizationId = cleanCopyId(rawOrganizationId);
  // Sem tenant real não há resolução: nunca consultar tenant fantasma.
  if (!organizationId) return null;
  const subject = normalizeSubject(rawSubject);
  // Import dinâmico de propósito: `lib/prisma` instancia Pool/valida env no module load e este
  // módulo é importado por `whatsapp.service.ts`, carregado por testes de unidade que não
  // exercitam estes caminhos — mesmo padrão do import dinâmico em `whatsapp.service.ts`.
  const { prisma } = await import('../../../lib/prisma.js');

  if (subject.contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: subject.contactId, organizationId },
      select: { id: true },
    });
    // contactId explícito é a identidade afirmada pelo caller: se não existe NESTE tenant,
    // NÃO cair para leadId/telefone — isso gravaria/revogaria o consentimento de outra pessoa
    // a partir de identificadores inconsistentes (ou de outro tenant) no mesmo pedido.
    return contact?.id ?? null;
  }

  if (subject.leadId) {
    const lead = await prisma.lead.findFirst({
      where: { id: subject.leadId, organizationId },
      select: { contactId: true },
    });
    if (lead?.contactId) return lead.contactId;
  }

  const phone = subject.phoneE164 ? toE164BR(subject.phoneE164) : null;
  if (phone) {
    // Import dinâmico pelo mesmo motivo acima (e evita ciclo estático whatsappMessage ↔ consent).
    const { findContactByPhone } = await import('./whatsappContactLookup.js');
    const found = await findContactByPhone(organizationId, phone);
    if (found) return found.id;
  }

  return null;
}

/**
 * Checagem de envio (chamado por `sendWhatsAppMessage` quando `requireOptInConsent` está ativo).
 * Fail-closed: sem contato resolvível ou sem grant ativo, devolve `false` — o caller bloqueia.
 */
export async function hasWhatsAppOptIn(
  rawOrganizationId: string,
  subject: WhatsAppConsentSubject,
): Promise<boolean> {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) return false;
  const contactId = await resolveContactId(organizationId, subject);
  // Vínculo com o DESTINO: quando o número de destino resolve para um contato cadastrado,
  // é o consentimento DESSE contato que vale — o grant do lead não autoriza enviar para o
  // número de outra pessoa (caller com leadId certo e número errado). Só quando o número não
  // casa com nenhum contato (ex.: WhatsApp do titular ainda não cadastrado nos campos do
  // Contact) a resolução cai para contactId/leadId, preservando o fluxo legítimo.
  let contactId: string | null = null;
  const phone = subject.phoneE164 ? toE164BR(subject.phoneE164) : null;
  if (phone) {
    const { findContactByPhone } = await import('./whatsappContactLookup.js');
    contactId = (await findContactByPhone(organizationId, phone))?.id ?? null;
  }
  if (!contactId) {
    contactId = await resolveContactId(organizationId, { ...subject, phoneE164: null });
  }
  if (!contactId) return false;

  const { prisma } = await import('../../../lib/prisma.js');
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, organizationId },
    select: { customFields: true },
  });
  return isWhatsAppOptInActive(contact?.customFields);
}

/** subjectRef estável para a cadeia de auditoria — nunca PII em claro (o tokenizer faz HMAC). */
function chainSubjectRef(subject: WhatsAppConsentSubject, contactId: string): string {
  const phone = subject.phoneE164 ? toE164BR(subject.phoneE164) : null;
  return phone ?? `contact:${contactId}`;
}

async function appendConsentAudit(
  kind: 'grant' | 'revoke',
  organizationId: string,
  subjectRef: string,
  meta: {
    source?: string | null;
    channel?: string | null;
    manifestedAt?: string | null;
    contactId: string;
  },
): Promise<boolean> {
  try {
    const { consentAuditChain } = await import('../../../lib/security/consentChainFactory.js');
    if (kind === 'grant') {
      await consentAuditChain.recordConsent({
        organizationId,
        subjectRef,
        purpose: WHATSAPP_OPT_IN_CHAIN_PURPOSE,
        termsVersion: WHATSAPP_OPT_IN_TERMS_VERSION,
        detail: JSON.stringify({
          source: meta.source ?? null,
          channel: meta.channel ?? null,
          manifestedAt: meta.manifestedAt ?? null,
        }),
      });
    } else {
      await consentAuditChain.revokeConsent(
        organizationId,
        subjectRef,
        'TITULAR_REQUEST',
        undefined,
        { detail: JSON.stringify({ contactId: meta.contactId }) },
      );
    }
  } catch (error: any) {
    // A prova operacional (customFields) já foi gravada — falha da cadeia é visível, não fatal
    // (mesmo contrato de publicLead.service.ts).
    logger.error(
      { err: error, organizationId, event: `whatsapp_optin_chain_${kind}_failed` },
      'Consent audit chain append failed for WhatsApp opt-in',
    );
    return false;
  }
  return true;
}

/**
 * Registra o opt-in do titular para mensagens WhatsApp iniciadas pela empresa. Idempotente:
 * re-gravar com consentimento já ativo só atualiza metadados (grantedAt/source) — não duplica
 * prova nem quebra a cadeia com eventos CONSENT redundantes.
 */
export async function recordWhatsAppOptIn(
  rawOrganizationId: string,
  rawInput: RecordWhatsAppOptInInput,
): Promise<WhatsAppConsentResult> {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) return { recorded: false, contactId: null, reason: 'contact_not_found' };
  const input: RecordWhatsAppOptInInput = {
    ...normalizeSubject(rawInput),
    source: cleanCopyId(rawInput.source),
    grantedByUserId: cleanCopyId(rawInput.grantedByUserId),
  };
  if (!validEvidence(input)) {
    return { recorded: false, contactId: null, reason: 'evidence_required' };
  }
  const contactId = await resolveContactId(organizationId, input);
  if (!contactId) {
    logger.warn(
      { organizationId, hasLeadId: Boolean(input.leadId), hasPhone: Boolean(input.phoneE164) },
      '[whatsapp-consent] Opt-in não registrado: nenhum contato resolvido no tenant.',
    );
    return { recorded: false, contactId: null, reason: 'contact_not_found' };
  }

  const { prisma } = await import('../../../lib/prisma.js');
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, organizationId },
    select: { customFields: true },
  });
  if (!contact) {
    return { recorded: false, contactId: null, reason: 'contact_not_found' };
  }

  const existing = cleanCopyRecord(contact.customFields);
  const now = new Date().toISOString();
  const wasActive = isWhatsAppOptInActive(contact.customFields);
  if (!wasActive) {
    const chained = await appendConsentAudit(
      'grant',
      organizationId,
      chainSubjectRef(input, contactId),
      { source: input.source, channel: input.channel, manifestedAt: input.manifestedAt, contactId },
    );
    if (!chained) {
      // Sem prova append-only não há grant válido (LGPD art. 8º): fail-closed.
      return { recorded: false, contactId, reason: 'audit_chain_failed' };
    }
  }

  await prisma.contact.update({
    where: { id: contactId, organizationId },
    data: {
      customFields: {
        ...existing,
        [CUSTOM_FIELDS_KEY]: {
          grantedAt: now,
          source: input.source,
          channel: input.channel,
          manifestedAt: input.manifestedAt,
          termsVersion: WHATSAPP_OPT_IN_TERMS_VERSION,
          grantedByUserId: input.grantedByUserId ?? null,
          // Re-grant após revogação limpa o revokedAt — consentimento volta a ficar ativo.
          revokedAt: null,
        },
      },
    },
  });

  if (wasActive) {
    logger.info(
      { organizationId, contactId },
      '[whatsapp-consent] Opt-in já estava ativo — customFields atualizado sem novo evento na cadeia.',
    );
  }

  logger.info(
    {
      organizationId,
      contactId,
      hasLeadId: Boolean(input.leadId),
      hasPhone: Boolean(input.phoneE164),
    },
    '[whatsapp-consent] Opt-in de WhatsApp registrado para o titular.',
  );
  return { recorded: true, contactId };
}

/**
 * Revoga o opt-in (art. 8º §5º / art. 18, IX). Mantém `grantedAt`/`source` para prova — só marca
 * `revokedAt`. Usado pelo caminho de opt-out (STOP/SAIR em `whatsappMessage.service.ts`) e pela
 * rota `/consent` com action=revoked. Devolve `recorded:false` quando não há consentimento ativo
 * (nada a revogar — não é erro).
 */
export async function revokeWhatsAppOptIn(
  rawOrganizationId: string,
  rawSubject: WhatsAppConsentSubject,
): Promise<WhatsAppConsentResult> {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) return { recorded: false, contactId: null, reason: 'contact_not_found' };
  const subject = normalizeSubject(rawSubject);
  const contactId = await resolveContactId(organizationId, subject);
  if (!contactId) {
    return { recorded: false, contactId: null, reason: 'contact_not_found' };
  }

  const { prisma } = await import('../../../lib/prisma.js');
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, organizationId },
    select: { customFields: true },
  });
  if (!contact) {
    return { recorded: false, contactId: null, reason: 'contact_not_found' };
  }

  if (!isWhatsAppOptInActive(contact.customFields)) {
    return { recorded: false, contactId, reason: 'not_found' };
  }

  const existing = cleanCopyRecord(contact.customFields);
  const previous = readOptIn(contact.customFields) ?? {};
  await prisma.contact.update({
    where: { id: contactId, organizationId },
    data: {
      customFields: {
        ...existing,
        [CUSTOM_FIELDS_KEY]: {
          // Campos tipados (não spread do StoredOptIn cru, que é `unknown`) — InputJsonValue
          // do Prisma exige valores JSON concretos.
          grantedAt: typeof previous.grantedAt === 'string' ? previous.grantedAt : null,
          source: typeof previous.source === 'string' ? previous.source : null,
          termsVersion:
            typeof previous.termsVersion === 'string'
              ? previous.termsVersion
              : WHATSAPP_OPT_IN_TERMS_VERSION,
          grantedByUserId:
            typeof previous.grantedByUserId === 'string' ? previous.grantedByUserId : null,
          revokedAt: new Date().toISOString(),
        },
      },
    },
  });

  await appendConsentAudit('revoke', organizationId, chainSubjectRef(subject, contactId), {
    contactId,
  });

  logger.info(
    { organizationId, contactId, hasLeadId: Boolean(subject.leadId) },
    '[whatsapp-consent] Opt-in de WhatsApp revogado para o titular.',
  );
  return { recorded: true, contactId };
}

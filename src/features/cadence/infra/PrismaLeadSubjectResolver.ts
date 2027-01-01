import { toE164BR } from '../../../lib/phone.js';
import { prisma } from '../../../lib/prisma.js';
import type { LeadSubjectResolver } from '../application/cadenceService.js';
import { resolveBusinessTimeZone } from '../domain/businessWindow.js';

/**
 * Resolve o sujeito de opt-out (e-mail/telefone) a partir do `Lead.contact` — o único lugar onde
 * esses dados vivem hoje (`Lead` não tem e-mail/telefone próprio, só via `Contact`). Usado pelo
 * worker de cadência (CYC-008, onda-19) antes de checar `isOptedOut` para o canal do próximo toque.
 *
 * POS4-17-CADENCE-TZ: a mesma consulta também resolve o fuso do destinatário para a janela
 * comercial por lead (`domain/businessWindow.ts`). Não existe coluna `timezone` em Lead/Org —
 * a cadeia documentada é: `Lead.customFields.timezone` (IANA explícito, escape hatch sem
 * migration) → UF de `Company.state` → fallback `America/Sao_Paulo`. O custo é zero: `customFields`
 * e `company.state` entram no mesmo `select` que já buscava o contato.
 */
/**
 * FIX-CADENCIAS-39: artefato de cópia (fullwidth/zero-width/BOM) em tenant/lead
 * consultava fantasma — sujeito sem e-mail/telefone, e o opt-out registrado só
 * por e-mail/telefone (ex.: STOP do telefone) não casava. Variante casa a forma
 * limpa; só-invisível vale como ausente e não consulta.
 */
function cleanCopyValue(value: string | null | undefined): string | null {
  const cleaned = value
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

export const prismaLeadSubjectResolver: LeadSubjectResolver = {
  async resolve(rawOrganizationId, rawLeadId) {
    const organizationId = cleanCopyValue(rawOrganizationId);
    const leadId = cleanCopyValue(rawLeadId);
    if (!organizationId || !leadId) {
      return {
        leadId: leadId ?? '',
        email: null,
        phoneE164: null,
        timeZone: resolveBusinessTimeZone({ explicitTimeZone: null, state: null }),
      };
    }
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      select: {
        customFields: true,
        contact: { select: { email: true, whatsapp: true, phone: true } },
        company: { select: { state: true } },
      },
    });

    const customFields =
      lead?.customFields &&
      typeof lead.customFields === 'object' &&
      !Array.isArray(lead.customFields)
        ? (lead.customFields as Record<string, unknown>)
        : null;
    // Chave/valor do fuso também podem vir copiados (`ｔｉｍｅｚｏｎｅ` /
    // `Ａｍｅｒｉｃａ／...`): sem limpar, o fuso explícito era descartado.
    const rawTimeZone = customFields
      ? Object.entries(customFields).find(([key]) => cleanCopyValue(key) === 'timezone')?.[1]
      : null;
    const explicitTimeZone = typeof rawTimeZone === 'string' ? cleanCopyValue(rawTimeZone) : null;

    return {
      leadId,
      email: cleanCopyValue(lead?.contact?.email),
      // WhatsApp só-invisível não bloqueia o fallback para o telefone; dígitos
      // fullwidth dobram antes do E.164 (`\D` os apagaria).
      phoneE164: toE164BR(
        cleanCopyValue(lead?.contact?.whatsapp) ??
          cleanCopyValue(lead?.contact?.phone) ??
          undefined,
      ),
      timeZone: resolveBusinessTimeZone({
        explicitTimeZone,
        state: lead?.company?.state ?? null,
      }),
    };
  },
};

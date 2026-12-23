import type { Lead } from '../../../types/index.js';

/**
 * FIX-PIPELINES-50: snapshot legado/importado do Kanban de leads (ou eco de cópia de
 * PDF/planilha/página) traz identidade/rótulo/data em largura total ou com zero-width.
 * Sem limpar, o mesmo lead nas duas grafias renderizava duplicado, a seleção e o mapa de
 * donos não casavam, status/temperatura/enriquecimento caíam fora do domínio e a data
 * variante virava inválida (estagnação some). Identidade e rótulo casam a forma limpa
 * (NFKC dobra fullwidth/NBSP para ASCII, zero-width/BOM/hífen suave removidos);
 * só-invisível vale como ausente.
 */
export function cleanKanbanLeadCopyText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanId(value: string): string {
  // Id só-invisível não tem forma limpa: preserva a grafia gravada como identidade para o
  // card não sumir nem colidir com outro quebrado.
  return cleanKanbanLeadCopyText(value) || value;
}

function cleanOptional(value: string | null | undefined): string | null {
  return cleanKanbanLeadCopyText(value) || null;
}

function cleanDate<T>(value: T): T {
  return (typeof value === 'string' ? cleanKanbanLeadCopyText(value) : value) as T;
}

export function normalizeKanbanLead(lead: Lead): Lead {
  return {
    ...lead,
    id: cleanId(lead.id),
    status: cleanKanbanLeadCopyText(lead.status) as Lead['status'],
    temperature: cleanOptional(lead.temperature) as Lead['temperature'],
    owner: cleanOptional(lead.owner),
    companyId: cleanOptional(lead.companyId),
    contactId: cleanOptional(lead.contactId),
    bitrixLeadId: cleanOptional(lead.bitrixLeadId),
    bitrixDealId: cleanOptional(lead.bitrixDealId),
    lastInteraction: cleanDate(lead.lastInteraction),
    createdAt: cleanDate(lead.createdAt),
    updatedAt: cleanDate(lead.updatedAt),
    company: lead.company
      ? {
          ...lead.company,
          tradeName: cleanKanbanLeadCopyText(lead.company.tradeName),
          legalName: cleanKanbanLeadCopyText(lead.company.legalName),
          segment: cleanOptional(lead.company.segment),
          enrichmentStatus: cleanOptional(
            lead.company.enrichmentStatus,
          ) as typeof lead.company.enrichmentStatus,
          enrichmentSource: cleanOptional(lead.company.enrichmentSource),
          technologies: (lead.company.technologies ?? [])
            .map((tech) => cleanKanbanLeadCopyText(tech))
            .filter(Boolean),
        }
      : lead.company,
    contact: lead.contact
      ? { ...lead.contact, name: cleanKanbanLeadCopyText(lead.contact.name) }
      : lead.contact,
  };
}

/** Mesmo lead nas duas grafias entra uma vez só (primeira ocorrência vence). */
export function dedupeKanbanLeads(leads: readonly Lead[]): Lead[] {
  const seen = new Set<string>();
  return leads.map(normalizeKanbanLead).filter((lead) => {
    if (seen.has(lead.id)) return false;
    seen.add(lead.id);
    return true;
  });
}

/** Seleção gravada em qualquer grafia casa o id limpo do card. */
export function isKanbanLeadSelected(
  selectedLeadIds: ReadonlySet<string> | undefined,
  leadId: string,
): boolean {
  if (!selectedLeadIds) return false;
  if (selectedLeadIds.has(leadId)) return true;
  for (const selected of selectedLeadIds) {
    if (cleanId(selected) === leadId) return true;
  }
  return false;
}

/** Nome do dono casa chave/valor em qualquer grafia; só-invisível vale como ausente. */
export function resolveKanbanOwnerName(
  ownerNameById: Record<string, string> | undefined,
  owner: string | null | undefined,
): string | null {
  const cleanOwner = cleanKanbanLeadCopyText(owner);
  if (!cleanOwner) return null;
  if (ownerNameById) {
    for (const [key, name] of Object.entries(ownerNameById)) {
      if (cleanKanbanLeadCopyText(key) === cleanOwner) {
        return cleanKanbanLeadCopyText(name) || cleanOwner;
      }
    }
  }
  return cleanOwner;
}

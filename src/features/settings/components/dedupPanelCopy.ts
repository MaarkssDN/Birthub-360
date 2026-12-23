// FIX-DEDUP-44: snapshot legado/importado dos painéis de deduplicação pode trazer
// artefato de cópia (fullwidth/zero-width). Sem limpar na leitura do preview, o
// sobrevivente em variante não casava o id limpo (mesclagem destrutiva revisada
// às cegas), título/nome só-invisível vencia o fallback, status/matchedBy em
// variante caíam no rótulo errado e moeda fullwidth quebrava o Intl
// (RangeError derrubando o painel). Reconhecimento só na leitura: o registro
// legado segue gravado como está no backend.

const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g;

/** Rótulo/identidade na forma limpa: NFKC dobra fullwidth/NBSP, invisível sai. */
export function cleanDedupPanelText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

function dedupeBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function cleanIds(ids: string[], survivorId: string): string[] {
  return [...new Set(ids.map(cleanDedupPanelText).filter(Boolean))].filter(
    (id) => id !== survivorId,
  );
}

export interface DedupPanelLead {
  id: string;
  title: string | null;
  amount: number | null;
  currency: string;
  status: string;
  createdAt: string;
}

export interface DedupPanelLeadGroup {
  contactId: string;
  survivorId: string;
  duplicateIds: string[];
  leads: DedupPanelLead[];
}

export function normalizeLeadDedupGroups(groups: DedupPanelLeadGroup[]): DedupPanelLeadGroup[] {
  const normalized = groups.map((group) => {
    const survivorId = cleanDedupPanelText(group.survivorId);
    return {
      contactId: cleanDedupPanelText(group.contactId),
      survivorId,
      duplicateIds: cleanIds(group.duplicateIds, survivorId),
      leads: dedupeBy(
        group.leads.map((lead) => ({
          ...lead,
          id: cleanDedupPanelText(lead.id),
          title: cleanDedupPanelText(lead.title) || null,
          currency: cleanDedupPanelText(lead.currency).toUpperCase(),
          status: cleanDedupPanelText(lead.status) || 'Sem status',
        })),
        (lead) => lead.id,
      ),
    };
  });
  return dedupeBy(normalized, (group) => group.contactId);
}

/** Moeda em variante casa o código limpo; código inválido não derruba o painel. */
export function formatDedupAmount(amount: number | null, currency: string): string {
  if (amount == null) return '—';
  const code = cleanDedupPanelText(currency).toUpperCase();
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return amount.toLocaleString('pt-BR', { style: 'currency', currency: code });
    } catch {
      // código bem-formado mas desconhecido do Intl: cai no formato simples
    }
  }
  const plain = amount.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return code ? `${plain} ${code}` : plain;
}

export interface DedupPanelCompany {
  id: string;
  legalName: string;
  tradeName: string;
  cnpj: string | null;
  enrichmentStatus: string;
  createdAt: string;
}

export interface DedupPanelCompanyGroup {
  key: string;
  matchedBy: 'cnpj' | 'tradeName' | 'mixed';
  survivorId: string;
  duplicateIds: string[];
  companies: DedupPanelCompany[];
}

function cleanMatchedBy(value: string): DedupPanelCompanyGroup['matchedBy'] {
  const cleaned = cleanDedupPanelText(value);
  return cleaned === 'cnpj' || cleaned === 'mixed' ? cleaned : 'tradeName';
}

export function normalizeCompanyDedupGroups(
  groups: DedupPanelCompanyGroup[],
): DedupPanelCompanyGroup[] {
  const normalized = groups.map((group) => {
    const survivorId = cleanDedupPanelText(group.survivorId);
    return {
      key: cleanDedupPanelText(group.key),
      matchedBy: cleanMatchedBy(group.matchedBy),
      survivorId,
      duplicateIds: cleanIds(group.duplicateIds, survivorId),
      companies: dedupeBy(
        group.companies.map((company) => ({
          ...company,
          id: cleanDedupPanelText(company.id),
          legalName: cleanDedupPanelText(company.legalName),
          tradeName: cleanDedupPanelText(company.tradeName),
          cnpj: cleanDedupPanelText(company.cnpj) || null,
          enrichmentStatus: cleanDedupPanelText(company.enrichmentStatus) || 'Sem status',
        })),
        (company) => company.id,
      ),
    };
  });
  return dedupeBy(normalized, (group) => `${group.matchedBy}:${group.key}`);
}

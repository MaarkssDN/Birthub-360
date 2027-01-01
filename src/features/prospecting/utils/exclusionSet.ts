import { normalizeCompanyDomain } from './domain.js';
function fallbackHostname(website?: string | null): string | null {
  if (website == null || website === '') return null;
  try {
    const host = new URL(website.includes('://') ? website : 'https://' + website).hostname
      .toLowerCase()
      .replace(/^www\./, '');
    return host.includes('.') ? host : null;
  } catch {
    return null;
  }
}

// Nome sem acento/caixa/espaçamento/pontuação: "São Paulo  Logística" (CRM) e
// "sao paulo logistica" (provider) são a mesma empresa — só trim/lowercase
// fragmentava a chave e a empresa excluída reaparecia na descoberta. Idem
// "Acme S.A." × "ACME SA" e "A.B. Logística" × "AB Logistica": pontuação
// vira espaço e sequências de iniciais de uma letra colapsam ("s a" → "sa"),
// preservando o sufixo societário na chave ("sa" ≠ "ltda").
function normalizeName(name: string): string {
  const tokens = name
    // Cópia de PDF/página/planilha traz o nome com letra de largura total
    // ou caractere invisível ("Ａｃｍｅ ＳＡ", "Ac\u200Bme"): mesma
    // empresa do cadastro limpo, mas [^a-z0-9] descartava as fullwidth
    // (chave vazia/fragmentada) e o invisível virava separador ("ac me")
    // — a empresa excluída reaparecia na descoberta. NFKC dobra
    // fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave são
    // removidos antes de acento/caixa; nenhum faz parte de nome real.
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  // Colapsa só sequências de tokens de uma letra ("s a" → "sa"); palavra
  // curta real não funde com a inicial seguinte ("de a" segue "de a").
  const collapsed: string[] = [];
  let initials = '';
  for (const token of tokens) {
    if (token.length === 1) {
      initials += token;
    } else {
      if (initials) collapsed.push(initials);
      initials = '';
      collapsed.push(token);
    }
  }
  if (initials) collapsed.push(initials);
  return collapsed.join(' ');
}

/**
 * Conjunto de empresas a excluir de uma descoberta (já cadastradas no CRM, já rejeitadas, ou já
 * escolhidas nesta mesma busca) — casa por domínio normalizado quando disponível, caindo para o
 * nome fantasia só quando nenhum dos dois lados tem site conhecido. Casar só por nome era frágil:
 * "JSL" e "JSL Logística S.A." nunca batiam como a mesma empresa, então uma empresa já salva no
 * CRM com o nome ligeiramente diferente do que a Apollo devolve continuava reaparecendo em buscas
 * futuras. O domínio usa a normalização canônica: a cópia local anterior mantinha o ponto
 * final do host ("empresa.com." ≠ "empresa.com") e aceitava host inválido como chave.
 */
export class ExclusionSet {
  private readonly domains = new Set<string>();
  private readonly names = new Set<string>();
  private readonly namesWithoutDomain = new Set<string>();

  has(name: string, website?: string | null): boolean {
    const domain = normalizeCompanyDomain(website) || fallbackHostname(website);
    if (domain && this.domains.has(domain)) return true;
    return domain
      ? this.namesWithoutDomain.has(normalizeName(name))
      : this.names.has(normalizeName(name));
  }

  add(name: string, website?: string | null): void {
    const domain = normalizeCompanyDomain(website) || fallbackHostname(website);
    if (domain) this.domains.add(domain);
    else this.namesWithoutDomain.add(normalizeName(name));
    this.names.add(normalizeName(name));
  }

  get size(): number {
    return this.names.size;
  }
}

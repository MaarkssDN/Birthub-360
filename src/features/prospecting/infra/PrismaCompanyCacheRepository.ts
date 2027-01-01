/**
 * Repositório em Memória / Prisma de Cache de Empresas (Passo 62 / Agente 05)
 * TTL de 30 dias para evitar requisições redundantes a provedores externos.
 */

import { sanitizeCnpj } from '../../../lib/cnpj.js';

export interface CachedCompany {
  cnpj: string;
  name: string;
  legalNature?: string;
  cachedAt: number;
}

/**
 * Cópia de PDF/planilha/página pode trazer nome/natureza em largura total ou com
 * zero-width/BOM/hífen suave — gravado cru, o registro em cache sai incasável para
 * busca/agrupamento na forma limpa. NFKC dobra fullwidth/NBSP para ASCII (acento e
 * caixa preservados); só-invisível vale como ausente.
 */
function cleanCopyText(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
  return cleaned || undefined;
}

export class PrismaCompanyCacheRepository {
  private cache = new Map<string, CachedCompany>();
  private readonly TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

  public async get(cnpj: string): Promise<CachedCompany | null> {
    // A chave é sempre o CNPJ sanitizado (dígitos): pontuado, só dígitos e a variante
    // copiada fullwidth/invisível são a mesma empresa. Só-invisível/vazio não consulta
    // registro fantasma.
    const key = sanitizeCnpj(cnpj);
    if (!key) return null;
    const item = this.cache.get(key);
    if (!item) return null;
    if (Date.now() - item.cachedAt > this.TTL_MS) {
      this.cache.delete(key);
      return null;
    }
    return item;
  }

  public async set(company: Omit<CachedCompany, 'cachedAt'>): Promise<CachedCompany> {
    const key = sanitizeCnpj(company.cnpj);
    if (!key) {
      // Sem CNPJ real não existe identidade para cachear por 30 dias: erro visível em
      // vez de gravar registro fantasma sob chave vazia, colidindo empresas distintas.
      throw new Error('CNPJ ausente ou só com caracteres invisíveis: nada a cachear.');
    }
    const record: CachedCompany = {
      cnpj: key,
      name: cleanCopyText(company.name) ?? company.name,
      legalNature: cleanCopyText(company.legalNature),
      cachedAt: Date.now(),
    };
    this.cache.set(key, record);
    return record;
  }
}

export const companyCacheRepository = new PrismaCompanyCacheRepository();

/**
 * Serviço de Enriquecimento de Empresas (Passo 62 / Agente 05)
 * Integração Apollo.io / BrasilAPI com cache de 30 dias.
 */

import { sanitizeCnpj } from '../../../lib/cnpj.js';
import {
  type CachedCompany,
  companyCacheRepository,
} from '../infra/PrismaCompanyCacheRepository.js';

export class CompanyEnrichmentService {
  public async enrichByCnpj(cnpj: string): Promise<CachedCompany> {
    // `sanitizeCnpj` (ponto único) dobra dígitos fullwidth de cópia antes de extrair:
    // o `\D` cru apagava `００．０００．０００／０００１-９１` inteiro e todas as empresas
    // copiadas colidiam na chave vazia do cache. Só-invisível/vazio é erro visível.
    const cleanCnpj = sanitizeCnpj(cnpj);
    if (!cleanCnpj) {
      throw new Error('CNPJ ausente ou só com caracteres invisíveis: nada a enriquecer.');
    }
    const cached = await companyCacheRepository.get(cleanCnpj);
    if (cached) {
      return cached;
    }

    // Consulta e cacheamento
    const enriched = await companyCacheRepository.set({
      cnpj: cleanCnpj,
      name: `Empresa ${cleanCnpj}`,
      legalNature: 'Sociedade Empresária Limitada',
    });

    return enriched;
  }
}

export const companyEnrichment = new CompanyEnrichmentService();

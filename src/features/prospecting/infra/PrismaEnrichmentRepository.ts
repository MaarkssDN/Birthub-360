import type { Company, Prisma, Contact, EnrichmentLog } from '@prisma/client';
import { redactEnrichmentRawData } from '../../../lib/enrichment/redactRawData.js';
import type { Company, Contact, EnrichmentLog, Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma.js';
import type { IEnrichmentRepository } from '../domain/IEnrichmentRepository.js';

export type { IEnrichmentRepository };

/**
 * Artefato de cópia (PDF/planilha/página/provider) ou chamador interno/IA direto no
 * adaptador: tenant/id/leadId/domínio em largura total ou com zero-width consultavam
 * tenant/registro fantasma — a empresa real não casava e o sinal de crawl/enriquecimento
 * era perdido em silêncio. NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen
 * suave são removidos; só-invisível vale como ausente (nunca consulta fantasma).
 */
function cleanCopyText(value?: string | null): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
}

/** Extrai o hostname (sem "www.") de uma URL/website — versão local e mínima para não criar
 * dependência de infra → services; aceita os mesmos formatos de `website` gravados na Company,
 * inclusive website legado gravado na variante copiada (esquema/host fullwidth). */
function websiteHostname(website: string | null): string | null {
  const cleaned = cleanCopyText(website);
  if (!cleaned) return null;
  try {
    const url = new URL(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
    return url.hostname.replace(/^www\./, '').toLowerCase() || null;
  } catch {
    return null;
  }
}

export class PrismaEnrichmentRepository implements IEnrichmentRepository {
  async findCompanyById(id: string, organizationId: string): Promise<Company | null> {
    const cleanId = cleanCopyText(id);
    const cleanOrganizationId = cleanCopyText(organizationId);
    if (!cleanId || !cleanOrganizationId) return null;
    return prisma.company.findFirst({
      where: { id: cleanId, organizationId: cleanOrganizationId },
    });
  }

  async findCompanyByWebsiteDomain(
    organizationId: string,
    domain: string,
  ): Promise<Company | null> {
    const cleanOrganizationId = cleanCopyText(organizationId);
    const normalized = cleanCopyText(domain)
      .toLowerCase()
      .replace(/^www\./, '');
    if (!cleanOrganizationId || !normalized) return null;
    // Filtro grosso no banco (contains no domínio) + verificação fina do hostname em JS — um
    // `contains` puro casaria "notexample.com" com "example.com" e gravaria sinal na empresa
    // errada (dedupe/tenant corretos, mas alvo errado é pior que não persistir).
    const candidates = await prisma.company.findMany({
      where: {
        organizationId: cleanOrganizationId,
        website: { contains: normalized, mode: 'insensitive' },
      },
      select: { id: true, website: true },
      take: 50,
    });
    const match = candidates.find((c) => websiteHostname(c.website) === normalized);
    if (!match) return null;
    return prisma.company.findFirst({ where: { id: match.id, organizationId } });
  }

  async findLeadCompanyId(leadId: string, organizationId: string): Promise<string | null> {
    const cleanLeadId = cleanCopyText(leadId);
    const cleanOrganizationId = cleanCopyText(organizationId);
    if (!cleanLeadId || !cleanOrganizationId) return null;
    const lead = await prisma.lead.findFirst({
      where: { id: cleanLeadId, organizationId: cleanOrganizationId },
      select: { companyId: true },
    });
    return lead?.companyId ?? null;
  }

  async updateCompany(
    id: string,
    organizationId: string,
    data: Prisma.CompanyUpdateInput,
  ): Promise<Company> {
    const cleanId = cleanCopyText(id);
    const cleanOrganizationId = cleanCopyText(organizationId);
    if (!cleanId || !cleanOrganizationId) throw new Error('Company not found for tenant');
    // Tenant no próprio WHERE (não só na leitura anterior): update por id solto
    // dependia de o chamador ter escopado antes e de não haver troca de tenant
    // entre leitura e escrita.
    const { count } = await prisma.company.updateMany({
      where: { id: cleanId, organizationId: cleanOrganizationId },
      data,
    });
    if (count === 0) throw new Error('Company not found for tenant');
    const updated = await prisma.company.findFirst({
      where: { id: cleanId, organizationId: cleanOrganizationId },
    });
      where: { id, organizationId },
    const updated = await prisma.company.findFirst({ where: { id, organizationId } });
    if (!updated) throw new Error('Company not found for tenant');
    return updated;
  async updateCompany(id: string, data: Prisma.CompanyUpdateInput): Promise<Company> {
    return prisma.company.update({ where: { id: cleanCopyText(id) }, data });
  async updateCompany(id: string, organizationId: string, data: Prisma.CompanyUpdateInput): Promise<Company> {
    return prisma.company.update({ where: { id, organizationId }, data });
  }

  async findContactsEmailsAndPhones(
    companyId: string,
    organizationId: string,
  ): Promise<Pick<Contact, 'email' | 'phone'>[]> {
    const cleanCompanyId = cleanCopyText(companyId);
    const cleanOrganizationId = cleanCopyText(organizationId);
    if (!cleanCompanyId || !cleanOrganizationId) return [];
    return prisma.contact.findMany({
      where: { companyId: cleanCompanyId, organizationId: cleanOrganizationId },
    if (!cleanCompanyId) return [];
      where: { companyId: cleanCompanyId },
      where: { companyId, organizationId },
      select: { email: true, phone: true },
    });
  }

  async createContacts(data: Prisma.ContactCreateManyInput[]): Promise<number> {
    if (data.length === 0) return 0;
    const res = await prisma.contact.createMany({ data });
    return res.count;
  }

  async createEnrichmentLog(
    data: Prisma.EnrichmentLogUncheckedCreateInput,
  ): Promise<EnrichmentLog> {
    // PII minimizada na escrita: rawData nunca guarda QSA/e-mails/telefones integrais.
    return prisma.enrichmentLog.create({
      data: { ...data, rawData: redactEnrichmentRawData(data.rawData) },
    });
  }

  async deleteEnrichmentLogsCreatedBefore(cutoff: Date): Promise<number> {
    // Expurgo em lotes limitados: um deleteMany global sem teto pode travar a
    // tabela num backlog grande. Cada chamada remove no máximo 20×500; o restante
    // sai no próximo ciclo de retenção (oportunista, por processo).
    let total = 0;
    for (let batch = 0; batch < 20; batch += 1) {
      const expired = await prisma.enrichmentLog.findMany({
        where: { createdAt: { lt: cutoff } },
        select: { id: true },
        take: 500,
      });
      if (expired.length === 0) break;
      const res = await prisma.enrichmentLog.deleteMany({
        where: { id: { in: expired.map((log) => log.id) } },
      });
      total += res.count;
      if (expired.length < 500) break;
    }
    return total;
  }
}

export const defaultEnrichmentRepository = new PrismaEnrichmentRepository();

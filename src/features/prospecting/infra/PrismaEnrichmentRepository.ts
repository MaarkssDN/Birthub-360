import type { Company, Prisma, Contact, EnrichmentLog } from '@prisma/client';
import { redactEnrichmentRawData } from '../../../lib/enrichment/redactRawData.js';
import { prisma } from '../../../lib/prisma.js';
import type { IEnrichmentRepository } from '../domain/IEnrichmentRepository.js';
export type { IEnrichmentRepository };

/** Extrai o hostname (sem "www.") de uma URL/website — versão local e mínima para não criar
 * dependência de infra → services; aceita os mesmos formatos de `website` gravados na Company. */
function websiteHostname(website: string | null): string | null {
  if (!website) return null;
  try {
    const url = new URL(website.startsWith('http') ? website : `https://${website}`);
    return url.hostname.replace(/^www\./, '').toLowerCase() || null;
  } catch {
    return null;
  }
}

export class PrismaEnrichmentRepository implements IEnrichmentRepository {
  async findCompanyById(id: string, organizationId: string): Promise<Company | null> {
    return prisma.company.findFirst({ where: { id, organizationId } });
  }

  async findCompanyByWebsiteDomain(
    organizationId: string,
    domain: string,
  ): Promise<Company | null> {
    const normalized = domain.trim().toLowerCase();
    if (!normalized) return null;
    // Filtro grosso no banco (contains no domínio) + verificação fina do hostname em JS — um
    // `contains` puro casaria "notexample.com" com "example.com" e gravaria sinal na empresa
    // errada (dedupe/tenant corretos, mas alvo errado é pior que não persistir).
    const candidates = await prisma.company.findMany({
      where: {
        organizationId,
        website: { contains: normalized, mode: 'insensitive' },
      },
      select: { id: true, website: true },
      take: 50,
    });
    const match = candidates.find((c) => websiteHostname(c.website) === normalized);
    if (!match) return null;
    return prisma.company.findUnique({ where: { id: match.id } });
  }

  async findLeadCompanyId(leadId: string, organizationId: string): Promise<string | null> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { companyId: true },
    });
    return lead?.companyId ?? null;
  }

  async updateCompany(
    id: string,
    organizationId: string,
    data: Prisma.CompanyUpdateInput,
  ): Promise<Company> {
    // Tenant no próprio WHERE (não só na leitura anterior): update por id solto
    // dependia de o chamador ter escopado antes e de não haver troca de tenant
    // entre leitura e escrita.
    const { count } = await prisma.company.updateMany({
      where: { id, organizationId },
      data,
    });
    if (count === 0) throw new Error('Company not found for tenant');
    const updated = await prisma.company.findFirst({ where: { id, organizationId } });
    if (!updated) throw new Error('Company not found for tenant');
    return updated;
  }

  async findContactsEmailsAndPhones(
    companyId: string,
    organizationId: string,
  ): Promise<Pick<Contact, 'email' | 'phone'>[]> {
    return prisma.contact.findMany({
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

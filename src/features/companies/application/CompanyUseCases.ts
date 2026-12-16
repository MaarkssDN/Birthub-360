import type { z } from 'zod';
import { logger } from '../../../lib/logger.js';
import { enrichmentQueue } from '../../../lib/queue/enrichment.queue.js';
import { companySchema } from '../../../lib/zod.js';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
import {
  ENRICHMENT_SYNC_BUDGET_MS,
  raceWithTimeout,
} from '../../../shared/application/raceWithTimeout.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';
import type { Company, CompanyRepository, CompanySort } from '../domain/Company.js';

export class CompanyUseCases extends BaseUseCases<Company, CompanyRepository> {
  constructor(companyRepository: CompanyRepository) {
    super(companyRepository);
  }

  async findCompanies(
    organizationId: string,
    query?: string,
    page: number = 1,
    limit: number = 50,
    sort?: CompanySort,
  ) {
    // Direto ao repositório (mesmo padrão de ContactUseCases.findContacts): o
    // BaseUseCases.findAll não conhece `sort` e a ordenação se perderia aqui.
    return this.repository.findAllWithFilters(organizationId, query, page, limit, sort);
  }

  async findCompanyById(organizationId: string, id: string) {
    return this.findById(organizationId, id);
  }

  async createCompany(organizationId: string, data: z.infer<typeof companySchema>) {
    const validated = companySchema.parse(data);
    const company = await this.create(organizationId, validated);

    // Dispatch para a fila de enriquecimento — organizationId é obrigatório para o
    // worker injetar o tenantId no requestContext e o Prisma/RLS encontrar a empresa.
    await enrichmentQueue?.add('enrich-company', {
      companyId: company.id,
      organizationId,
      cnpj: company.cnpj || undefined,
      segmentKeywords: company.segment ? [company.segment] : undefined,
    });

    return company;
  }

  async updateCompany(
    organizationId: string,
    id: string,
    data: Partial<z.infer<typeof companySchema>>,
  ) {
    return this.update(organizationId, id, data);
  }

  async deleteCompany(organizationId: string, id: string) {
    return this.delete(organizationId, id);
  }

  async enrichCompany(
    organizationId: string,
    id: string,
    data?: { cnpj?: string; segmentKeywords?: string[] },
  ) {
    const company = await this.repository.findById?.(organizationId, id);
    if (!company) throw new AppError('Company not found', 404);

    const outcome = await raceWithTimeout(
      enrichCompany(organizationId, id, {
        cnpj: data?.cnpj,
        segmentKeywords: data?.segmentKeywords,
      }),
      ENRICHMENT_SYNC_BUDGET_MS,
      (error) => logger.error({ err: error, companyId: id }, 'enrichCompany tardio falhou'),
    );
    // Provedores externos lentos: responde 202 (processando) e deixa o enriquecimento terminar.
    return outcome.timedOut ? { pending: true as const } : outcome.value;
  }
}

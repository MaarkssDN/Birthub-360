import type { z } from 'zod';
import { decideCnpjAutoEnrichment } from '../../../lib/integrations/erp/cnpjAutoEnrichment.js';
import { logger } from '../../../lib/logger.js';
import { queueCompanyEnrichment } from '../../../lib/queue/enrichment.queue.js';
import { companySchema } from '../../../lib/zod.js';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
import {
  ENRICHMENT_SYNC_BUDGET_MS,
  raceWithTimeout,
} from '../../../shared/application/raceWithTimeout.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';
import type { Company, CompanyRepository } from '../domain/Company.js';

export class CompanyUseCases extends BaseUseCases<Company, CompanyRepository> {
  constructor(companyRepository: CompanyRepository) {
    super(companyRepository);
  }

  async findCompanies(
    organizationId: string,
    query?: string,
    page: number = 1,
    limit: number = 50,
  ) {
    return this.findAll(organizationId, query, page, limit);
  }

  async findCompanyById(organizationId: string, id: string) {
    return this.findById(organizationId, id);
  }

  /**
   * N55 — despacho do enriquecimento automático pelo helper canônico
   * (`queueCompanyEnrichment`): jobId determinístico de dedup na fila e, sem
   * Redis, execução direta em segundo plano. O `enrichmentQueue?.add` cru que
   * o create usava era no-op silencioso sem Redis — a empresa nascia e o
   * preenchimento automático a partir do CNPJ simplesmente nunca acontecia.
   * Falha de despacho é logada (observável), mas não mascara a empresa já
   * persistida com um 500: o enriquecimento é efeito assíncrono, não a
   * escrita que o operador pediu.
   */
  private async dispatchAutoEnrichment(
    organizationId: string,
    company: Company,
    options?: { cnpj?: string; force?: boolean },
  ): Promise<void> {
    try {
      await queueCompanyEnrichment(
        {
          companyId: company.id,
          organizationId,
          cnpj: options?.cnpj ?? company.cnpj ?? undefined,
          segmentKeywords: company.segment ? [company.segment] : undefined,
        },
        { force: options?.force },
      );
    } catch (error) {
      logger.error(
        { err: error, companyId: company.id, organizationId },
        'dispatchAutoEnrichment: falha ao agendar enriquecimento automático',
      );
    }
  }

  async createCompany(organizationId: string, data: z.infer<typeof companySchema>) {
    const validated = companySchema.parse(data);
    const company = await this.create(organizationId, validated);

    // organizationId é obrigatório para o worker injetar o tenantId no
    // requestContext e o Prisma/RLS encontrar a empresa.
    await this.dispatchAutoEnrichment(organizationId, company);

    return company;
  }

  async updateCompany(
    organizationId: string,
    id: string,
    data: Partial<z.infer<typeof companySchema>>,
  ) {
    // Só busca o estado anterior quando o payload mexe no CNPJ — update comum
    // (nome, status, tags) não paga uma query a mais nem redispara provider.
    const previous =
      'cnpj' in data ? await this.repository.findById?.(organizationId, id) : undefined;
    const company = await this.update(organizationId, id, data);

    if ('cnpj' in data) {
      // Decisão sobre o CNPJ PERSISTIDO (o repositório normaliza/valida na
      // escrita), não sobre o texto cru do payload.
      const decision = decideCnpjAutoEnrichment(previous?.cnpj, company.cnpj);
      if (decision.shouldEnrich) {
        await this.dispatchAutoEnrichment(organizationId, company, {
          cnpj: decision.cnpj,
          force: decision.force,
        });
      }
    }

    return company;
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

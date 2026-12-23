import type { AbTestingRepository } from '../domain/AbTesting.js';
import { prismaAbTestingRepository } from '../infrastructure/PrismaAbTestingRepository.js';

export class ABTestingService {
  constructor(private readonly repository: AbTestingRepository = prismaAbTestingRepository) {}

  /**
   * Registra o uso de um prompt específico para um Lead.
   */
  async logPromptUsage(
    organizationId: string,
    leadId: string,
    promptVariant: 'A' | 'B',
    promptName: string,
  ): Promise<void> {
    return this.repository.recordPromptUsage({
      organizationId,
      leadId,
      promptVariant,
      promptName,
    });
    return this.repository.recordPromptUsage({ organizationId, leadId, promptVariant, promptName });
  }

  /**
   * Retorna taxa de conversão (status = 'Negocios_Ganhos') de leads que receberam variante A vs B.
   */
  async getConversionRates(
    organizationId: string,
    promptName: string,
  ): Promise<{ variantA: number; variantB: number }> {
    const [variantA, variantB] = await Promise.all([
      this.conversionRateForVariant(organizationId, 'A', promptName),
      this.conversionRateForVariant(organizationId, 'B', promptName),
    ]);

    return { variantA, variantB };
  }

  /** Retorna 0 quando a variante ainda não tem nenhuma interação rastreada — zero real, não invenção. */
  private async conversionRateForVariant(
    organizationId: string,
    variant: 'A' | 'B',
    promptName: string,
  ): Promise<number> {
    const leadIds = await this.repository.findLeadIdsForVariant(
      organizationId,
      variant,
      promptName,
    );
    if (leadIds.length === 0) return 0;

    const wonCount = await this.repository.countConvertedLeads(organizationId, leadIds);
    return (wonCount / leadIds.length) * 100;
  }
}

export const abTestingService = new ABTestingService();

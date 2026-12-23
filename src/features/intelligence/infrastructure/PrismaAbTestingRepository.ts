import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { assertLeadInTenant } from '../../../lib/tenantFkGuard.js';
import type { AbTestingRepository, LogPromptUsageInput } from '../domain/AbTesting.js';

const WON = 'Negocios_Ganhos';

export class PrismaAbTestingRepository implements AbTestingRepository {
  async recordPromptUsage(input: LogPromptUsageInput): Promise<void> {
    const { organizationId, leadId, promptVariant, promptName } = input;
    try {
      // A Note usa FK simples leadId (sem amarra de tenant): sem esta guarda,
      // o registro de uso nasceria na timeline de lead de outra organização.
      await assertLeadInTenant(organizationId, leadId);
      // Lead estrangeiro/soft-deletado não recebe Note de tracking.
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!lead) return;
      await prisma.note.create({
        data: {
          leadId,
          author: 'Atlas Intelligence AI (A/B Testing)',
          content: `Aplicação do teste A/B: Foi utilizada a variante '${promptVariant}' do modelo '${promptName}'.`,
        },
      });
    } catch (err) {
      logger.error({ leadId, promptVariant, err }, 'Failed to log prompt usage in lead notes');
    }
  }

  async findLeadIdsForVariant(
    organizationId: string,
    variant: 'A' | 'B',
    promptName: string,
  ): Promise<string[]> {
    const notes = await prisma.note.findMany({
      where: {
        content: { contains: `variante '${variant}' do modelo '${promptName}'` },
        lead: { organizationId },
      },
      select: { leadId: true },
    });
    return Array.from(
      new Set(notes.map((n) => n.leadId).filter((id): id is string => Boolean(id))),
    );
  }

  async countConvertedLeads(organizationId: string, leadIds: string[]): Promise<number> {
    if (leadIds.length === 0) return 0;
    return prisma.lead.count({
      where: { id: { in: leadIds }, organizationId, status: WON },
    });
  }
}

export const prismaAbTestingRepository = new PrismaAbTestingRepository();

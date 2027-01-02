import { requestContext } from '../async-context.js';
import { logger } from '../logger.js';
import { prisma } from '../prisma.js';

/**
 * Descoberta de organizações com lead ativo para workers cross-tenant.
 *
 * O bypass de RLS é usado SOMENTE para listar ids de `Organization` (allowlist
 * Semgrep/RLS); `Lead` nunca é lido sob bypass. A existência de lead não
 * soft-deletado é conferida por organização, sob RLS real de tenant, em ordem
 * determinística. Falha ao verificar uma organização não aborta as demais: o
 * erro é acumulado em `failures` (o chamador decide falha total vs parcial).
 */
export async function discoverOrganizationIdsWithLeads(
  failures: unknown[],
  logMessage: string,
  logContext: Record<string, unknown> = {},
): Promise<string[]> {
  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );
  const organizationIds: string[] = [];
  const sortedIds = organizations
    .map((organization) => organization.id)
    .sort((a, b) => a.localeCompare(b));
  for (const organizationId of sortedIds) {
    try {
      const lead = await requestContext.run({ tenantId: organizationId }, () =>
        prisma.lead.findFirst({
          where: { organizationId, deletedAt: null },
          select: { id: true },
        }),
      );
      if (lead) organizationIds.push(organizationId);
    } catch (err: any) {
      failures.push(err);
      logger.error({ err, organizationId, ...logContext }, logMessage);
    }
  }
  return organizationIds;
}

import type { PrismaClient } from '@prisma/client';
import { AppError } from '../shared/middlewares/errorHandler.js';
import { prisma } from './prisma.js';

/**
 * Guardas de FK por tenant (FIX-TENANT-FK-GUARD-20261215, achado P1 do Cadu).
 *
 * As FKs `Contact.companyId`, `Lead.companyId/contactId`, `Activity.leadId` e
 * `TimelineEvent.leadId` são simples no schema: nada no banco impede gravar
 * `organizationId` de um tenant apontando para registro de outro (a checagem
 * de FK do Postgres não passa por RLS). A correção estrutural é FK composta
 * com `organizationId` (proposta no MOD-04 da MSG-20261215-0261, donos
 * Pietro/Vera/Nilo); até lá, todo write path que recebe id de fora deve
 * conferir o vínculo contra a organização antes de gravar — mesmo padrão de
 * `assertLeadRelationsInTenant` (PrismaLeadRepository),
 * `assertContactCompanyInTenant` (PrismaContactRepository) e
 * `assertActivityLeadInTenant` (activities/infra/leadOwnership), aqui
 * centralizado para os caminhos que ainda não tinham guarda.
 *
 * Id estrangeiro, inexistente ou soft-deletado vira o mesmo erro 400, sem
 * revelar se o registro existe em outro tenant.
 */
export type TenantFkGuardClient = Pick<PrismaClient, 'company' | 'contact' | 'lead'>;

export async function assertCompanyInTenant(
  organizationId: string,
  companyId: string,
  client: TenantFkGuardClient = prisma,
): Promise<void> {
  const company = await client.company.findFirst({
    where: { id: companyId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!company) {
    throw new AppError('Empresa vinculada não encontrada nesta organização.', 400);
  }
}

export async function assertContactInTenant(
  organizationId: string,
  contactId: string,
  client: TenantFkGuardClient = prisma,
): Promise<void> {
  const contact = await client.contact.findFirst({
    where: { id: contactId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!contact) {
    throw new AppError('Contato vinculado não encontrado nesta organização.', 400);
  }
}

export async function assertLeadInTenant(
  organizationId: string,
  leadId: string,
  client: TenantFkGuardClient = prisma,
): Promise<void> {
  const lead = await client.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!lead) {
    throw new AppError('Lead vinculado não encontrado nesta organização.', 400);
  }
}

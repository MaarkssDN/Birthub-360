import { prisma } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

/**
 * Tenancy defense-in-depth (DEBT-0018, auditoria 2026-11-18 CRM-04): `contactSchema.companyId`
 * é `z.string()` puro — um id de empresa de OUTRA organização passava direto e o contato ficava
 * vinculado cross-tenant (vazando PII da empresa alheia via `include: { company: true }` se a
 * RLS estivesse inativa). Mesmo padrão de `assertLeadRelationsInTenant` em
 * PrismaLeadRepository.ts e de `assertActivityLeadInTenant` em activities/infra/leadOwnership.ts:
 * valida a FK referenciada com `findFirst` escopado por tenant antes de qualquer escrita — id
 * estrangeiro (inclusive `""`, que antes violava a FK com 500) vira 400, sem vínculo órfão.
 * `null`/ausente (limpeza de vínculo) não é validado: não há o que conferir.
 *
 * Compartilhado entre PrismaContactRepository e ContactService: os dois caminhos de escrita de
 * contato que aceitam `companyId` precisam da mesma validação — antes só o repositório validava
 * e o service gravava sem conferir (o método privado duplicado no repositório nunca era chamado).
 */
export async function assertContactCompanyInTenant(
  organizationId: string,
  companyId?: string | null,
): Promise<void> {
  if (companyId === null || companyId === undefined) return;
  const found = await prisma.company.findFirst({
    where: { id: companyId, organizationId },
    select: { id: true },
  });
  if (!found) throw new AppError('Empresa vinculada não encontrada.', 400);
}

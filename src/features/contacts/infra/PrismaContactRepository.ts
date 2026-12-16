import type { Prisma } from '@prisma/client';
import { contactSearchIndexClauses } from '../../../lib/crypto/piiIndex.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { Contact, ContactRepository, ContactSort } from '../domain/Contact.js';

/**
 * Tenancy defense-in-depth (DEBT-0018, auditoria 2026-11-18 CRM-04): `contactSchema.companyId`
 * é `z.string()` puro — um id de empresa de OUTRA organização passava direto e o contato ficava
 * vinculado cross-tenant (vazando PII da empresa alheia via `include: { company: true }` se a
 * RLS estivesse inativa). Mesmo padrão de `assertLeadRelationsInTenant` em
 * PrismaLeadRepository.ts: valida a FK referenciada com `findFirst` escopado por tenant antes
 * de qualquer escrita — id estrangeiro vira 404, sem vínculo órfão. `null`/ausente (limpeza de
 * vínculo) não é validado: não há o que conferir.
 */
async function assertContactCompanyInTenant(
  organizationId: string,
  companyId?: string | null,
): Promise<void> {
  if (companyId === null || companyId === undefined) return;
  const found = await prisma.company.findFirst({
    where: { id: companyId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!found) throw new AppError('Empresa vinculada não encontrada.', 400);
}

const CONTACT_SORT_FIELDS = ['name', 'seniority', 'createdAt'] as const;

function contactOrderBy(sort?: ContactSort): Prisma.ContactOrderByWithRelationInput[] {
  if (
    sort &&
    (CONTACT_SORT_FIELDS as readonly string[]).includes(sort.field) &&
    (sort.direction === 'asc' || sort.direction === 'desc')
  ) {
    // seniority é anulável: sem nulls explícito o Postgres põe nulos no topo em
    // desc (NULL é "maior" que qualquer valor) — contato sem seniority lideraria
    // a lista decrescente. Nulos sempre no fim, nas duas direções (R2 do G4).
    // name/createdAt são obrigatórios no schema, sem caso de nulo.
    if (sort.field === 'seniority') {
      return [{ seniority: { sort: sort.direction, nulls: 'last' } }, { id: 'asc' }];
    }
    return [{ [sort.field]: sort.direction }, { id: 'asc' }];
  }
  return [{ createdAt: 'desc' }, { id: 'asc' }];
}

export class PrismaContactRepository implements ContactRepository {
  async findAllWithFilters(
    organizationId: string,
    query?: string,
    page: number = 1,
    limit: number = 50,
    sort?: ContactSort,
  ): Promise<{ data: Contact[]; meta: unknown }> {
    const where: Prisma.ContactWhereInput = { organizationId };
    if (query) {
      // email/phone/whatsapp cifrados em repouso (ver src/lib/crypto/piiFields.ts) — busca
      // livre por SUBSTRING nesses três campos não é mais possível (nenhum índice de
      // igualdade resolve `contains` arbitrário). `contactSearchIndexClauses` cobre os casos
      // de busca exata que continuam funcionando: e-mail completo, ou dígitos de telefone que
      // batem com os últimos 8 dígitos de um `phone`/`whatsapp` cadastrado.
      where.OR = [
        { name: { contains: query, mode: 'insensitive' } },
        { role: { contains: query, mode: 'insensitive' } },
        { department: { contains: query, mode: 'insensitive' } },
        { company: { tradeName: { contains: query, mode: 'insensitive' } } },
        { company: { legalName: { contains: query, mode: 'insensitive' } } },
        ...contactSearchIndexClauses(query),
      ];
    }

    const skip = (page - 1) * limit;

    const [data, total] = await runInTransaction(
      async (tx) => {
        return Promise.all([
          tx.contact.findMany({
            where,
            skip,
            take: limit,
            include: { company: true },
            // Ordenação server-side com allowlist fechada (Blueprint 45 Onda 0B): campo/direção
            // fora da lista caem no default atual (createdAt desc); nunca interpolar entrada do
            // usuário em orderBy. Desempate estável por id para a paginação não repetir/pular
            // linhas entre páginas. Tenancy (where.organizationId) intocada.
            orderBy: contactOrderBy(sort),
          }),
          tx.contact.count({ where }),
        ]);
      },
      { organizationId },
    );

    return {
      data: data as unknown as Contact[],
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(organizationId: string, id: string): Promise<Contact | null> {
    const contact = await prisma.contact.findFirst({
      where: { id, organizationId },
      include: { company: true, leads: true },
    });
    return contact as unknown as Contact | null;
  }

  /**
   * DEBT-0018: companyId precisa pertencer à mesma organização do contato.
   * Antes o create/update repassava companyId sem validar tenant — um contato
   * da org A podia ser vinculado a uma empresa da org B (a FK só garante que a
   * empresa existe, não que é do mesmo tenant). FK composta ideal esbarra em
   * limitação do Prisma (organizationId já participa da relação `organization`);
   * a validação explícita é o fechamento correto no nível de aplicação.
   */
  private async assertCompanyBelongsToOrg(
    organizationId: string,
    companyId: string | null | undefined,
  ): Promise<void> {
    if (!companyId) return;
    const company = await prisma.company.findFirst({
      where: { id: companyId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!company) {
      throw new AppError('Company not found for this organization', 404);
    }
  }

  async create(
    organizationId: string,
    data: Partial<Contact> & { birthDate?: string | Date },
  ): Promise<Contact> {
    await assertContactCompanyInTenant(organizationId, data.companyId);

    return prisma.contact.create({
      data: {
        ...data,
        // FIX-LEADS-TENANT-2: id/soft-delete nunca vêm do payload (mass assignment).
        id: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deleteReason: undefined,
        organizationId,
        birthDate: data.birthDate ? new Date(data.birthDate) : null,
      } as Prisma.ContactUncheckedCreateInput,
    });
  }

  async update(
    organizationId: string,
    id: string,
    data: Partial<Contact> & { birthDate?: string | Date },
  ): Promise<Contact> {
    const updateData: Prisma.ContactUpdateInput = { ...data } as Prisma.ContactUpdateInput;
    if (data.birthDate) updateData.birthDate = new Date(data.birthDate);

    const existing = await prisma.contact.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Contact not found', 404);
    // Só valida quando o payload toca companyId — update sem o campo não pode falhar por uma
    // empresa que já estava vinculada antes (legada ou criada por outro fluxo).
    if (data.companyId !== undefined) {
      await assertContactCompanyInTenant(organizationId, data.companyId);
    }

    // FIX-LEADS-TENANT-2: escrita autocontida no tenant (antes where só {id}, dependendo
    // do pré-check + RLS) e sem transferência de tenant/soft-delete via payload.
    return prisma.contact.update({
      where: { id, organizationId },
      data: {
        ...updateData,
        id: undefined,
        organizationId: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deleteReason: undefined,
      } as Prisma.ContactUpdateInput,
    });
  }

  async delete(organizationId: string, id: string): Promise<Contact> {
    const existing = await prisma.contact.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Contact not found', 404);
    return prisma.contact.delete({ where: { id, organizationId } });
  }
}

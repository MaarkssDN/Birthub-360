import type { Prisma } from '@prisma/client';
import { contactSearchIndexClauses } from '../../../lib/crypto/piiIndex.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { CONTACT_STATUS, cleanCopyIdentifier } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { Contact, ContactRepository, ContactSort } from '../domain/Contact.js';
import { assertContactCompanyInTenant } from './companyOwnership.js';

/**
 * FIX-LEADS-49: a fronteira do adaptador Prisma seguia crua para chamador
 * direto (IA/interno/importação, sem passar pelo contactSchema) — tenant/id/
 * companyId, nome/cargo/departamento/canais/status e busca/ordenação em
 * largura total ou com zero-width consultavam/gravavam fantasma e
 * só-invisível passava como presente. Variante casa a forma limpa;
 * tenant/id/nome/status/companyId só-invisível ou inválido é 400 sem
 * consultar/gravar; campo opcional só-invisível vira null.
 */
function cleanOrganizationId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('organizationId deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanContactId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('id do contato deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanOptionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
  return cleaned === '' ? null : cleaned;
}

function cleanContactWriteData<T extends Record<string, unknown>>(data: T): T {
  const cleaned: Record<string, unknown> = { ...data };
  if ('name' in cleaned) {
    const name = typeof cleaned.name === 'string' ? cleanCopyIdentifier(cleaned.name) : '';
    if (name === '') throw new AppError('Nome é obrigatório', 400);
    cleaned.name = name;
  }
  for (const field of ['role', 'department', 'phone', 'whatsapp', 'linkedin', 'seniority']) {
    if (field in cleaned) cleaned[field] = cleanOptionalText(cleaned[field]);
  }
  if ('email' in cleaned) {
    const email = cleanOptionalText(cleaned.email);
    cleaned.email = email == null ? email : email.toLowerCase();
  }
  if ('status' in cleaned && cleaned.status !== undefined) {
    const status = typeof cleaned.status === 'string' ? cleanCopyIdentifier(cleaned.status) : '';
    if (!(CONTACT_STATUS as readonly string[]).includes(status)) {
      throw new AppError('status deve ser um status de contato válido.', 400);
    }
    cleaned.status = status;
  }
  if ('companyId' in cleaned && cleaned.companyId !== undefined && cleaned.companyId !== null) {
    const companyId =
      typeof cleaned.companyId === 'string' ? cleanCopyIdentifier(cleaned.companyId) : '';
    if (companyId === '') throw new AppError('Empresa é obrigatória', 400);
    cleaned.companyId = companyId;
  }
  if ('observations' in cleaned && typeof cleaned.observations === 'string') {
    // Texto livre: grafia preservada, só o invisível sai.
    const observations = cleaned.observations.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
    cleaned.observations = observations === '' ? null : observations;
  }
  if ('birthDate' in cleaned && typeof cleaned.birthDate === 'string') {
    cleaned.birthDate = cleanCopyIdentifier(cleaned.birthDate);
  }
  return cleaned as T;
}

/**
 * FIX-LEADS-49: a fronteira do adaptador Prisma seguia crua para chamador
 * direto (IA/interno/importação, sem passar pelo contactSchema) — tenant/id/
 * companyId, nome/cargo/departamento/canais/status e busca/ordenação em
 * largura total ou com zero-width consultavam/gravavam fantasma e
 * só-invisível passava como presente. Variante casa a forma limpa;
 * tenant/id/nome/status/companyId só-invisível ou inválido é 400 sem
 * consultar/gravar; campo opcional só-invisível vira null.
 */
function cleanOrganizationId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('organizationId deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanContactId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('id do contato deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanOptionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
  return cleaned === '' ? null : cleaned;
}

function cleanContactWriteData<T extends Record<string, unknown>>(data: T): T {
  const cleaned: Record<string, unknown> = { ...data };
  if ('name' in cleaned) {
    const name = typeof cleaned.name === 'string' ? cleanCopyIdentifier(cleaned.name) : '';
    if (name === '') throw new AppError('Nome é obrigatório', 400);
    cleaned.name = name;
  }
  for (const field of ['role', 'department', 'phone', 'whatsapp', 'linkedin', 'seniority']) {
    if (field in cleaned) cleaned[field] = cleanOptionalText(cleaned[field]);
  }
  if ('email' in cleaned) {
    const email = cleanOptionalText(cleaned.email);
    cleaned.email = email == null ? email : email.toLowerCase();
  }
  if ('status' in cleaned && cleaned.status !== undefined) {
    const status = typeof cleaned.status === 'string' ? cleanCopyIdentifier(cleaned.status) : '';
    if (!(CONTACT_STATUS as readonly string[]).includes(status)) {
      throw new AppError('status deve ser um status de contato válido.', 400);
    }
    cleaned.status = status;
  }
  if ('companyId' in cleaned && cleaned.companyId !== undefined && cleaned.companyId !== null) {
    const companyId =
      typeof cleaned.companyId === 'string' ? cleanCopyIdentifier(cleaned.companyId) : '';
    if (companyId === '') throw new AppError('Empresa é obrigatória', 400);
    cleaned.companyId = companyId;
  }
  if ('observations' in cleaned && typeof cleaned.observations === 'string') {
    // Texto livre: grafia preservada, só o invisível sai.
    const observations = cleaned.observations.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
    cleaned.observations = observations === '' ? null : observations;
  }
  if ('birthDate' in cleaned && typeof cleaned.birthDate === 'string') {
    cleaned.birthDate = cleanCopyIdentifier(cleaned.birthDate);
  }
  return cleaned as T;
}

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
  // FIX-LEADS-49: campo/direção copiados fullwidth/invisível caíam no
  // default em silêncio; limpa antes da allowlist (fora dela segue default).
  const field = sort && typeof sort.field === 'string' ? cleanCopyIdentifier(sort.field) : '';
  const direction =
    sort && typeof sort.direction === 'string' ? cleanCopyIdentifier(sort.direction) : '';
  if (
    (CONTACT_SORT_FIELDS as readonly string[]).includes(field) &&
    (direction === 'asc' || direction === 'desc')
  ) {
    // seniority é anulável: sem nulls explícito o Postgres põe nulos no topo em
    // desc (NULL é "maior" que qualquer valor) — contato sem seniority lideraria
    // a lista decrescente. Nulos sempre no fim, nas duas direções (R2 do G4).
    // name/createdAt são obrigatórios no schema, sem caso de nulo.
    if (field === 'seniority') {
      return [{ seniority: { sort: direction, nulls: 'last' } }, { id: 'asc' }];
    }
    return [{ [field]: direction }, { id: 'asc' }];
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
    organizationId = cleanOrganizationId(organizationId);
    const where: Prisma.ContactWhereInput = { organizationId };
    // FIX-LEADS-21: busca com bordas ("  Ana  ", colar de planilha) ia crua ao
    // contains e não casava o nome gravado sem bordas; só-espaços é truthy e
    // filtrava por espaços em vez de listar tudo como a busca vazia. Trim:
    // vazio vira sem filtro, borda some.
    // FIX-LEADS-49: busca fullwidth/invisível também casa a forma limpa;
    // só-invisível vale como busca vazia.
    const search = typeof query === 'string' ? cleanCopyIdentifier(query) : undefined;
    if (search) {
      // email/phone/whatsapp cifrados em repouso (ver src/lib/crypto/piiFields.ts) — busca
      // livre por SUBSTRING nesses três campos não é mais possível (nenhum índice de
      // igualdade resolve `contains` arbitrário). `contactSearchIndexClauses` cobre os casos
      // de busca exata que continuam funcionando: e-mail completo, ou dígitos de telefone que
      // batem com os últimos 8 dígitos de um `phone`/`whatsapp` cadastrado.
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { role: { contains: search, mode: 'insensitive' } },
        { department: { contains: search, mode: 'insensitive' } },
        { company: { tradeName: { contains: search, mode: 'insensitive' } } },
        { company: { legalName: { contains: search, mode: 'insensitive' } } },
        ...contactSearchIndexClauses(search),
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
      where: { id: cleanContactId(id), organizationId: cleanOrganizationId(organizationId) },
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
    organizationId = cleanOrganizationId(organizationId);
    data = cleanContactWriteData(data as Record<string, unknown>) as typeof data;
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
    const {
      id: _ignoredId,
      organizationId: _ignoredOrg,
      ...safeData
    } = data as Record<string, unknown>;
    const updateData: Prisma.ContactUpdateInput = { ...safeData } as Prisma.ContactUpdateInput;
    if (data.birthDate) updateData.birthDate = new Date(data.birthDate);
    organizationId = cleanOrganizationId(organizationId);
    id = cleanContactId(id);
    data = cleanContactWriteData(data as Record<string, unknown>) as typeof data;
    const updateData: Prisma.ContactUpdateInput = { ...data } as Prisma.ContactUpdateInput;
    // FIX-LEADS-20: o schema aceita '' como "sem data" (parseableDateString) e o
    // create converte para null, mas o update só convertia valor truthy — o ''
    // cru ia ao Prisma num campo DateTime e limpar a data de nascimento virava
    // erro 500. Campo presente: ''/null limpa (null), data vira Date; ausente
    // não toca o valor gravado.
    if (data.birthDate !== undefined) {
      updateData.birthDate = data.birthDate ? new Date(data.birthDate) : null;
    }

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
      data: updateData as Prisma.ContactUpdateInput,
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
    organizationId = cleanOrganizationId(organizationId);
    id = cleanContactId(id);
    const existing = await prisma.contact.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Contact not found', 404);
    return prisma.contact.delete({ where: { id, organizationId } });
  }
}

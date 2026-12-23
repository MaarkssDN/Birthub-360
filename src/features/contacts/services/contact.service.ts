import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { contactSearchIndexClauses } from '../../../lib/crypto/piiIndex.js';
import { prisma } from '../../../lib/prisma.js';
import { assertCompanyInTenant } from '../../../lib/tenantFkGuard.js';
import { contactSchema } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';
import { assertContactCompanyInTenant } from '../infra/companyOwnership.js';

export class ContactService {
  async findAll(organizationId: string, query?: string, page: number = 1, limit: number = 50) {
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

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [data, total] = await prisma.$transaction([
      prisma.contact.findMany({
        where,
        skip,
        take: limit,
        include: { company: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      prisma.contact.count({ where }),
    ]);

    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async findById(organizationId: string, id: string) {
    return prisma.contact.findFirst({
      where: { id, organizationId },
      include: { company: true, leads: true },
    });
  }

  async create(organizationId: string, data: z.infer<typeof contactSchema>) {
    const validated = contactSchema.parse(data);
    // DEBT-0018: mesmo fechamento do PrismaContactRepository — companyId precisa
    // pertencer ao tenant antes de gravar (ver infra/companyOwnership.ts).
    await assertContactCompanyInTenant(organizationId, validated.companyId);
    // FK Contact.companyId é simples no schema (sem amarra de tenant no banco):
    // companyId vindo do payload precisa pertencer à organização, mesmo padrão
    // do PrismaContactRepository. Sem isto, contato nasce cross-tenant.
    await assertCompanyInTenant(organizationId, validated.companyId);
    return prisma.contact.create({
      data: {
        ...validated,
        organizationId,
        birthDate: validated.birthDate ? new Date(validated.birthDate) : null,
      },
    });
  }

  async update(organizationId: string, id: string, data: Partial<z.infer<typeof contactSchema>>) {
    const updateData: Prisma.ContactUpdateInput = {
      ...data,
      // FIX-LEADS-TENANT-8: sem transferência de tenant/soft-delete via payload.
      id: undefined,
      organizationId: undefined,
      deletedAt: undefined,
      deletedBy: undefined,
      deleteReason: undefined,
    };
    // FIX-LEADS-20: mesmo defeito do PrismaContactRepository — '' ("sem data"
    // no schema) ia cru ao Prisma no update e limpar birthDate virava 500.
    if (data.birthDate !== undefined) {
      updateData.birthDate = data.birthDate ? new Date(data.birthDate) : null;
    }
    // Ensure contact belongs to org (e não está soft-deletado)
    const existing = await prisma.contact.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!existing) throw new AppError('Contact not found', 404);
    // DEBT-0018: só valida quando o payload toca companyId (update parcial sem o
    // campo não falha por vínculo legado), mesmo critério do repositório.
    if (data.companyId !== undefined) {
      await assertContactCompanyInTenant(organizationId, data.companyId);
    }
    if (data.companyId) await assertCompanyInTenant(organizationId, data.companyId);

    // organizationId também no `where` do update em si (mesmo padrão de PrismaLeadRepository)
    // — hardening, não corrige falha explorável (pré-check acima + RLS já bloqueiam).
    return prisma.contact.update({
      where: { id, organizationId },
      data: updateData,
    });
  }

  async delete(organizationId: string, id: string) {
    const existing = await prisma.contact.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Contact not found', 404);
    return prisma.contact.delete({ where: { id, organizationId } });
  }

  /** Enriquece a empresa vinculada ao contato (Receita Federal + Google Negócios + Apollo) e retorna o contato atualizado. */
  async enrich(organizationId: string, id: string) {
    const contact = await prisma.contact.findFirst({ where: { id, organizationId } });
    if (!contact) throw new AppError('Contact not found', 404);
    if (!contact.companyId)
      throw new AppError('Contato sem empresa vinculada — não é possível enriquecer', 422);

    const result = await enrichCompany(organizationId, contact.companyId, {});
    const updated = await this.findById(organizationId, id);

    return { contact: updated, fit: result.fit, enrichment: result };
  }
}
export const contactService = new ContactService();

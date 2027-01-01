import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { contactSearchIndexClauses } from '../../../lib/crypto/piiIndex.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { contactSchema } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';

export class ContactService {
  async findAll(organizationId: string, query?: string, page: number = 1, limit: number = 50) {
    const where: Prisma.ContactWhereInput = { organizationId, deletedAt: null };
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
      where: { id, organizationId, deletedAt: null },
      include: { company: true, leads: true },
    });
  }

  async create(organizationId: string, data: z.infer<typeof contactSchema>) {
    const validated = contactSchema.parse(data);
    const { companyId, ...rest } = validated;
    // Pré-check tenant/soft-delete da company (Samuel 114 item 1 / Noemi 116 P1):
    // FK simples não garante mesmo tenant; 404 genérico sem escrita. Check+escrita
    // na mesma transação (runInTransaction) fecha a janela TOCTOU do fluxo.
    return runInTransaction(
      async () => {
        const company = await prisma.company.findFirst({
          where: { id: companyId, organizationId, deletedAt: null },
        });
        if (!company) throw new AppError('Company not found', 404);
        return prisma.contact.create({
          data: {
            ...rest,
            company: { connect: { id: companyId } },
            organization: { connect: { id: organizationId } },
            birthDate: validated.birthDate ? new Date(validated.birthDate) : null,
          },
        });
      },
      { organizationId },
    );
  }

  async update(organizationId: string, id: string, data: Partial<z.infer<typeof contactSchema>>) {
    const {
      companyId,
      birthDate,
      organizationId: _organizationId,
      id: _id,
      deletedAt: _da,
      deletedBy: _db,
      deleteReason: _dr,
      ...rest
    } = data as typeof data & Record<string, unknown>;
    const updateData: Prisma.ContactUpdateInput = {
      ...rest,
      ...(companyId !== undefined ? { company: { connect: { id: companyId } } } : {}),
      // FIX-LEADS-TENANT-8: sem transferência de tenant/soft-delete via payload.
    };
    // FIX-LEADS-20: mesmo defeito do PrismaContactRepository — '' ("sem data"
    // no schema) ia cru ao Prisma no update e limpar birthDate virava 500.
    if (birthDate !== undefined) {
      const d = birthDate ? new Date(birthDate as string) : null;
      if (d && isNaN(d.getTime())) throw new AppError('birthDate invalida', 422);
      updateData.birthDate = d;
    }
    // Pré-checks + escrita na mesma transação (Samuel 114 item 5 / Noemi 116 P2).
    return runInTransaction(
      async () => {
        // Ensure contact belongs to org (e não está soft-deletado)
        const existing = await prisma.contact.findFirst({
          where: { id, organizationId, deletedAt: null },
        });
        if (!existing) throw new AppError('Contact not found', 404);

        if (companyId !== undefined) {
          const company = await prisma.company.findFirst({
            where: { id: companyId as string, organizationId, deletedAt: null },
          });
          if (!company) throw new AppError('Company not found', 404);
        }
        // organizationId também no `where` do update em si (mesmo padrão de PrismaLeadRepository).
        return prisma.contact.update({
          where: { id, organizationId, deletedAt: null },
          data: updateData,
        });
      },
      { organizationId },
    );
  }

  async delete(organizationId: string, id: string) {
    // deletedAt explícito (defesa em profundidade além do interceptor) e fluxo
    // inteiro transacional: soft delete + cascade/audit atômicos (Noemi 116 P2).
    return runInTransaction(
      async () => {
        const existing = await prisma.contact.findFirst({
          where: { id, organizationId, deletedAt: null },
        });
        if (!existing) throw new AppError('Contact not found', 404);
        return prisma.contact.delete({ where: { id, organizationId, deletedAt: null } });
      },
      { organizationId },
    );
  }

  /** Enriquece a empresa vinculada ao contato (Receita Federal + Google Negócios + Apollo) e retorna o contato atualizado. */
  async enrich(organizationId: string, id: string) {
    const contact = await prisma.contact.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!contact) throw new AppError('Contact not found', 404);
    if (!contact.companyId)
      throw new Error('Contato sem empresa vinculada — não é possível enriquecer');

    const result = await enrichCompany(organizationId, contact.companyId, {});
    const updated = await this.findById(organizationId, id);

    return { contact: updated, fit: result.fit, enrichment: result };
  }
}
export const contactService = new ContactService();

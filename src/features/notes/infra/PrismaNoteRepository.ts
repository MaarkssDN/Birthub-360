import { prisma } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { Note, NoteEntityType, NoteRepository } from '../domain/Note.js';

const ENTITY_FK: Record<NoteEntityType, 'leadId' | 'companyId' | 'contactId'> = {
  lead: 'leadId',
  company: 'companyId',
  contact: 'contactId',
};

export class PrismaNoteRepository implements NoteRepository {
  async verifyEntity(
    organizationId: string,
    entityType: NoteEntityType,
    entityId: string,
  ): Promise<boolean> {
    if (entityType === 'lead') {
      return !!(await prisma.lead.findFirst({
        where: { id: entityId, organizationId, deletedAt: null },
      }));
    }
    if (entityType === 'company') {
      return !!(await prisma.company.findFirst({
        where: { id: entityId, organizationId, deletedAt: null },
      }));
    }
    return !!(await prisma.contact.findFirst({
      where: { id: entityId, organizationId, deletedAt: null },
    }));
  }

  async findByEntity(
    organizationId: string,
    entityType: NoteEntityType,
    entityId: string,
  ): Promise<Note[]> {
    const isValid = await this.verifyEntity(organizationId, entityType, entityId);
    if (!isValid) throw new AppError(`${entityType} not found`, 404);

    return prisma.note.findMany({
      where: { [ENTITY_FK[entityType]]: entityId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createForEntity(
    organizationId: string,
    entityType: NoteEntityType,
    entityId: string,
    content: string,
    author: string,
  ): Promise<Note> {
    const isValid = await this.verifyEntity(organizationId, entityType, entityId);
    if (!isValid) throw new AppError(`${entityType} not found`, 404);

    // Registra na Timeline só para Lead: TimelineEvent continua exclusivo de Lead (fora do
    // escopo de CRM-004/005, que pedem só Notes/Attachments cross-entity) — Company/Contact não
    // têm timeline própria hoje.
    if (entityType === 'lead') {
      // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
      const [note] = await prisma.$transaction([
        prisma.note.create({ data: { content, author, leadId: entityId } }),
        prisma.timelineEvent.create({
          data: {
            type: 'comment',
            description: `Nova nota adicionada por ${author}`,
            leadId: entityId,
          },
        }),
      ]);
      return note;
    }

    return prisma.note.create({
      data: { content, author, [ENTITY_FK[entityType]]: entityId },
    });
  }

  async delete(organizationId: string, noteId: string): Promise<Note> {
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        lead: { select: { organizationId: true } },
        company: { select: { organizationId: true } },
        contact: { select: { organizationId: true } },
      },
    });

    const parentOrgId =
      note?.lead?.organizationId ?? note?.company?.organizationId ?? note?.contact?.organizationId;

    if (!note || parentOrgId !== organizationId) {
      throw new AppError('Note not found', 404);
    }

    // FIX-LEADS-TENANT-4: delete autocontido no tenant via pai (Note não tem
    // organizationId próprio) — não depende só do pré-check acima.
    const { count } = await prisma.note.deleteMany({
      where: {
        id: noteId,
        OR: [
          { lead: { organizationId } },
          { company: { organizationId } },
          { contact: { organizationId } },
        ],
      },
    });
    if (count === 0) throw new AppError('Note not found', 404);
    return note;
  }
}

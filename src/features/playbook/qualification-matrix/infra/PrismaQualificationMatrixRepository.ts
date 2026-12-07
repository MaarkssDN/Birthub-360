import type { Prisma } from '@prisma/client';
import { prisma } from '../../../../lib/prisma.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import type {
  QualificationMatrixItem,
  QualificationMatrixItemRepository,
} from '../domain/QualificationMatrixItem.js';

export class PrismaQualificationMatrixRepository implements QualificationMatrixItemRepository {
  async findAllWithFilters(
    organizationId: string,
    brand?: string,
    page: number = 1,
    limit: number = 200,
  ): Promise<{ data: QualificationMatrixItem[]; meta: unknown }> {
    const where: Prisma.QualificationMatrixItemWhereInput = { organizationId };
    if (brand) where.brand = brand;

    const skip = (page - 1) * limit;

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [data, total] = await prisma.$transaction([
      prisma.qualificationMatrixItem.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'asc' },
      }),
      prisma.qualificationMatrixItem.count({ where }),
    ]);

    return {
      data: data as unknown as QualificationMatrixItem[],
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(organizationId: string, id: string): Promise<QualificationMatrixItem | null> {
    const item = await prisma.qualificationMatrixItem.findFirst({ where: { id, organizationId } });
    return item as unknown as QualificationMatrixItem | null;
  }

  async create(
    organizationId: string,
    data: Partial<QualificationMatrixItem>,
  ): Promise<QualificationMatrixItem> {
    const created = await prisma.qualificationMatrixItem.create({
      data: { ...data, organizationId } as Prisma.QualificationMatrixItemUncheckedCreateInput,
    });
    return created as unknown as QualificationMatrixItem;
  }

  async update(
    organizationId: string,
    id: string,
    data: Partial<QualificationMatrixItem>,
  ): Promise<QualificationMatrixItem> {
    const existing = await prisma.qualificationMatrixItem.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new AppError('Item de qualificação não encontrado', 404);
    const updated = await prisma.qualificationMatrixItem.update({
      where: { id },
      data: data as Prisma.QualificationMatrixItemUncheckedUpdateInput,
    });
    return updated as unknown as QualificationMatrixItem;
  }

  async delete(organizationId: string, id: string): Promise<QualificationMatrixItem> {
    const existing = await prisma.qualificationMatrixItem.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new AppError('Item de qualificação não encontrado', 404);
    const deleted = await prisma.qualificationMatrixItem.delete({ where: { id } });
    return deleted as unknown as QualificationMatrixItem;
  }
}

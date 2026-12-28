import type { Prisma } from '@prisma/client';
import { prisma } from '../../../../lib/prisma.js';
import { clampQueryLimit, clampQueryPage } from '../../../../shared/http/queryLimit.js';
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

    // Defesa em profundidade: mesmo chamado fora do controller, page/limit
    // inválidos nunca viram skip/take inválidos no Prisma.
    const safePage = clampQueryPage(page);
    const safeLimit = clampQueryLimit(limit, { defaultLimit: 200, maxLimit: 200 });
    const skip = (safePage - 1) * safeLimit;

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [data, total] = await prisma.$transaction([
      prisma.qualificationMatrixItem.findMany({
        where,
        skip,
        take: safeLimit,
        orderBy: { createdAt: 'asc' },
      }),
      prisma.qualificationMatrixItem.count({ where }),
    ]);

    return {
      data: data as unknown as QualificationMatrixItem[],
      meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) },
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
    // Tenant é do contexto autenticado, nunca do payload: id/organizationId
    // vindos em `data` são descartados e a escrita é amarrada ao tenant
    // (sem janela check-then-write só por id).
    const {
      id: _ignoredId,
      organizationId: _ignoredOrganizationId,
      ...safeData
    } = data as Record<string, unknown>;
    const updated = await prisma.qualificationMatrixItem.update({
      where: { id, organizationId },
      data: safeData as Prisma.QualificationMatrixItemUncheckedUpdateInput,
    });
    return updated as unknown as QualificationMatrixItem;
  }

  async delete(organizationId: string, id: string): Promise<QualificationMatrixItem> {
    const existing = await prisma.qualificationMatrixItem.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new AppError('Item de qualificação não encontrado', 404);
    const deleted = await prisma.qualificationMatrixItem.delete({ where: { id, organizationId } });
    return deleted as unknown as QualificationMatrixItem;
  }
}

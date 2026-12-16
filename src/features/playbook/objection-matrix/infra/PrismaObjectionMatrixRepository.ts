import type { Prisma } from '@prisma/client';
import { prisma } from '../../../../lib/prisma.js';
import { clampQueryLimit, clampQueryPage } from '../../../../shared/http/queryLimit.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import type {
  ObjectionMatrixItem,
  ObjectionMatrixItemRepository,
} from '../domain/ObjectionMatrixItem.js';

export class PrismaObjectionMatrixRepository implements ObjectionMatrixItemRepository {
  async findAllWithFilters(
    organizationId: string,
    brand?: string,
    page: number = 1,
    limit: number = 200,
  ): Promise<{ data: ObjectionMatrixItem[]; meta: unknown }> {
    const where: Prisma.ObjectionMatrixItemWhereInput = { organizationId };
    if (brand) where.brand = brand;

    // Defesa em profundidade: mesmo chamado fora do controller, page/limit
    // inválidos nunca viram skip/take inválidos no Prisma.
    const safePage = clampQueryPage(page);
    const safeLimit = clampQueryLimit(limit, { defaultLimit: 200, maxLimit: 200 });
    const skip = (safePage - 1) * safeLimit;

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [data, total] = await prisma.$transaction([
      prisma.objectionMatrixItem.findMany({
        where,
        skip,
        take: safeLimit,
        orderBy: { createdAt: 'asc' },
      }),
      prisma.objectionMatrixItem.count({ where }),
    ]);

    return {
      data: data as unknown as ObjectionMatrixItem[],
      meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) },
    };
  }

  async findById(organizationId: string, id: string): Promise<ObjectionMatrixItem | null> {
    const item = await prisma.objectionMatrixItem.findFirst({ where: { id, organizationId } });
    return item as unknown as ObjectionMatrixItem | null;
  }

  async create(
    organizationId: string,
    data: Partial<ObjectionMatrixItem>,
  ): Promise<ObjectionMatrixItem> {
    const created = await prisma.objectionMatrixItem.create({
      data: { ...data, organizationId } as Prisma.ObjectionMatrixItemUncheckedCreateInput,
    });
    return created as unknown as ObjectionMatrixItem;
  }

  async update(
    organizationId: string,
    id: string,
    data: Partial<ObjectionMatrixItem>,
  ): Promise<ObjectionMatrixItem> {
    const existing = await prisma.objectionMatrixItem.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Objeção não encontrada', 404);
    // Tenant é do contexto autenticado, nunca do payload: id/organizationId
    // vindos em `data` são descartados e a escrita é amarrada ao tenant
    // (sem janela check-then-write só por id).
    const {
      id: _ignoredId,
      organizationId: _ignoredOrganizationId,
      ...safeData
    } = data as Record<string, unknown>;
    const updated = await prisma.objectionMatrixItem.update({
      where: { id, organizationId },
      data: safeData as Prisma.ObjectionMatrixItemUncheckedUpdateInput,
    });
    return updated as unknown as ObjectionMatrixItem;
  }

  async delete(organizationId: string, id: string): Promise<ObjectionMatrixItem> {
    const existing = await prisma.objectionMatrixItem.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Objeção não encontrada', 404);
    const deleted = await prisma.objectionMatrixItem.delete({ where: { id, organizationId } });
    return deleted as unknown as ObjectionMatrixItem;
  }
}

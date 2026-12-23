import type { Prisma } from '@prisma/client';
import { prisma } from '../../../../lib/prisma.js';
import { clampQueryLimit, clampQueryPage } from '../../../../shared/http/queryLimit.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import {
  cleanMatrixCopyText,
  requireMatrixBrand,
  requireMatrixCopyText,
  requireMatrixFreeText,
} from '../../brandFilter.js';
import type {
  ObjectionMatrixItem,
  ObjectionMatrixItemRepository,
} from '../domain/ObjectionMatrixItem.js';

// Fronteira do adaptador (FIX-PLAYBOOKS-34): chamador direto aqui (roleplay,
// promoção curada, IA/interno) não passa pelo use case da FIX-PLAYBOOKS-32 —
// tenant/id/brand/segmento/persona/título em variante de cópia consultavam/
// gravavam fantasma e só-invisível passava como presente. Só campos
// conhecidos entram; update nunca move tenant nem reescreve id.
const COPY_FIELDS = ['segment', 'persona', 'objectionTitle'] as const;
const FREE_TEXT_FIELDS = ['objectionText', 'responseScript', 'keyDifferentiator'] as const;

function cleanBrandFilter(rawBrand?: string): string | undefined {
  if (rawBrand === undefined) return undefined;
  if (typeof rawBrand !== 'string') throw new AppError('Filtro brand inválido', 400);
  const brand = cleanMatrixCopyText(rawBrand) as string;
  return brand || undefined;
}

function cleanCreateData(data: Partial<ObjectionMatrixItem>) {
  const input = data ?? {};
  return {
    ...(input.id !== undefined ? { id: requireMatrixCopyText(input.id, 'id') } : {}),
    brand: requireMatrixBrand(input.brand),
    segment: requireMatrixCopyText(input.segment, 'segment'),
    persona: requireMatrixCopyText(input.persona, 'persona'),
    objectionTitle: requireMatrixCopyText(input.objectionTitle, 'objectionTitle'),
    objectionText: requireMatrixFreeText(input.objectionText, 'objectionText'),
    responseScript: requireMatrixFreeText(input.responseScript, 'responseScript'),
    keyDifferentiator: requireMatrixFreeText(input.keyDifferentiator, 'keyDifferentiator'),
  };
}

function cleanUpdateData(data: Partial<ObjectionMatrixItem>) {
  const input = data ?? {};
  const cleaned: Record<string, unknown> = {};
  if ('brand' in input) cleaned.brand = requireMatrixBrand(input.brand);
  for (const field of COPY_FIELDS) {
    if (field in input) cleaned[field] = requireMatrixCopyText(input[field], field);
  }
  for (const field of FREE_TEXT_FIELDS) {
    if (field in input) cleaned[field] = requireMatrixFreeText(input[field], field);
  }
  return cleaned;
}

export class PrismaObjectionMatrixRepository implements ObjectionMatrixItemRepository {
  async findAllWithFilters(
    rawOrganizationId: string,
    rawBrand?: string,
    page: number = 1,
    limit: number = 200,
  ): Promise<{ data: ObjectionMatrixItem[]; meta: unknown }> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const brand = cleanBrandFilter(rawBrand);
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

  async findById(rawOrganizationId: string, rawId: string): Promise<ObjectionMatrixItem | null> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const item = await prisma.objectionMatrixItem.findFirst({ where: { id, organizationId } });
    return item as unknown as ObjectionMatrixItem | null;
  }

  async create(
    rawOrganizationId: string,
    data: Partial<ObjectionMatrixItem>,
  ): Promise<ObjectionMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const created = await prisma.objectionMatrixItem.create({
      data: {
        ...cleanCreateData(data),
        organizationId,
      } as Prisma.ObjectionMatrixItemUncheckedCreateInput,
    });
    return created as unknown as ObjectionMatrixItem;
  }

  async update(
    rawOrganizationId: string,
    rawId: string,
    data: Partial<ObjectionMatrixItem>,
  ): Promise<ObjectionMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const cleaned = cleanUpdateData(data);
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
      where: { id },
      data: cleaned as Prisma.ObjectionMatrixItemUncheckedUpdateInput,
      where: { id, organizationId },
      data: safeData as Prisma.ObjectionMatrixItemUncheckedUpdateInput,
    });
    return updated as unknown as ObjectionMatrixItem;
  }

  async delete(rawOrganizationId: string, rawId: string): Promise<ObjectionMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const existing = await prisma.objectionMatrixItem.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Objeção não encontrada', 404);
    const deleted = await prisma.objectionMatrixItem.delete({ where: { id, organizationId } });
    return deleted as unknown as ObjectionMatrixItem;
  }
}

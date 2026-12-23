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
  QualificationCategory,
  QualificationFramework,
  QualificationMatrixItem,
  QualificationMatrixItemRepository,
} from '../domain/QualificationMatrixItem.js';

// Fronteira do adaptador (FIX-PLAYBOOKS-34): chamador direto aqui (roleplay,
// IA/interno) não passa pelo use case da FIX-PLAYBOOKS-32 — tenant/id/brand/
// segmento/persona/framework/categoria em variante de cópia consultavam/
// gravavam fantasma e só-invisível passava como presente. Só campos
// conhecidos entram; update nunca move tenant nem reescreve id.
const COPY_FIELDS = ['segment', 'persona'] as const;
const FREE_TEXT_FIELDS = ['questionText', 'idealAnswer'] as const;
const FRAMEWORKS: readonly QualificationFramework[] = [
  'SPIN',
  'BANT',
  'MEDDPICC',
  'SNAP',
  'CHALLENGER',
];
const CATEGORIES: readonly QualificationCategory[] = [
  'Situação',
  'Problema',
  'Implicação/Custo',
  'Necessidade/ROI',
];

function cleanBrandFilter(rawBrand?: string): string | undefined {
  if (rawBrand === undefined) return undefined;
  if (typeof rawBrand !== 'string') throw new AppError('Filtro brand inválido', 400);
  const brand = cleanMatrixCopyText(rawBrand) as string;
  return brand || undefined;
}

function requireFramework(value: unknown): QualificationFramework {
  const framework = requireMatrixCopyText(value, 'framework');
  if (!(FRAMEWORKS as readonly string[]).includes(framework)) {
    throw new AppError('framework inválido', 400);
  }
  return framework as QualificationFramework;
}

function requireCategory(value: unknown): QualificationCategory {
  const category = requireMatrixCopyText(value, 'questionCategory');
  if (!(CATEGORIES as readonly string[]).includes(category)) {
    throw new AppError('questionCategory inválido', 400);
  }
  return category as QualificationCategory;
}

function cleanCreateData(data: Partial<QualificationMatrixItem>) {
  const input = data ?? {};
  return {
    ...(input.id !== undefined ? { id: requireMatrixCopyText(input.id, 'id') } : {}),
    brand: requireMatrixBrand(input.brand),
    segment: requireMatrixCopyText(input.segment, 'segment'),
    persona: requireMatrixCopyText(input.persona, 'persona'),
    framework: requireFramework(input.framework),
    questionCategory: requireCategory(input.questionCategory),
    questionText: requireMatrixFreeText(input.questionText, 'questionText'),
    idealAnswer: requireMatrixFreeText(input.idealAnswer, 'idealAnswer'),
  };
}

function cleanUpdateData(data: Partial<QualificationMatrixItem>) {
  const input = data ?? {};
  const cleaned: Record<string, unknown> = {};
  if ('brand' in input) cleaned.brand = requireMatrixBrand(input.brand);
  for (const field of COPY_FIELDS) {
    if (field in input) cleaned[field] = requireMatrixCopyText(input[field], field);
  }
  if ('framework' in input) cleaned.framework = requireFramework(input.framework);
  if ('questionCategory' in input) {
    cleaned.questionCategory = requireCategory(input.questionCategory);
  }
  for (const field of FREE_TEXT_FIELDS) {
    if (field in input) cleaned[field] = requireMatrixFreeText(input[field], field);
  }
  return cleaned;
}

export class PrismaQualificationMatrixRepository implements QualificationMatrixItemRepository {
  async findAllWithFilters(
    rawOrganizationId: string,
    rawBrand?: string,
    page: number = 1,
    limit: number = 200,
  ): Promise<{ data: QualificationMatrixItem[]; meta: unknown }> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const brand = cleanBrandFilter(rawBrand);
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

  async findById(
    rawOrganizationId: string,
    rawId: string,
  ): Promise<QualificationMatrixItem | null> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const item = await prisma.qualificationMatrixItem.findFirst({
      where: { id, organizationId },
    });
    return item as unknown as QualificationMatrixItem | null;
  }

  async create(
    rawOrganizationId: string,
    data: Partial<QualificationMatrixItem>,
  ): Promise<QualificationMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const created = await prisma.qualificationMatrixItem.create({
      data: {
        ...cleanCreateData(data),
        organizationId,
      } as Prisma.QualificationMatrixItemUncheckedCreateInput,
    });
    return created as unknown as QualificationMatrixItem;
  }

  async update(
    rawOrganizationId: string,
    rawId: string,
    data: Partial<QualificationMatrixItem>,
  ): Promise<QualificationMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const cleaned = cleanUpdateData(data);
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
      where: { id },
      data: cleaned as Prisma.QualificationMatrixItemUncheckedUpdateInput,
      where: { id, organizationId },
      data: safeData as Prisma.QualificationMatrixItemUncheckedUpdateInput,
    });
    return updated as unknown as QualificationMatrixItem;
  }

  async delete(rawOrganizationId: string, rawId: string): Promise<QualificationMatrixItem> {
    const organizationId = requireMatrixCopyText(rawOrganizationId, 'organizationId');
    const id = requireMatrixCopyText(rawId, 'id');
    const existing = await prisma.qualificationMatrixItem.findFirst({
      where: { id, organizationId },
    });
    if (!existing) throw new AppError('Item de qualificação não encontrado', 404);
    const deleted = await prisma.qualificationMatrixItem.delete({ where: { id, organizationId } });
    return deleted as unknown as QualificationMatrixItem;
  }
}

import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma.js';
import type {
  UsageByModelRow,
  UsageByPromptRow,
  UsageLogRow,
  UsagePoint,
  UsageRepository,
} from '../domain/Usage.js';

export const MAX_USAGE_LOG_ROWS = 5_000;

/**
 * Cópia de PDF/planilha/painel traz fullwidth/zero-width: tenant em variante
 * consultava fantasma em todas as fontes (custo real sumia como "sem consumo")
 * e linha legada em variante saía incasável. A fronteira Prisma limpa na
 * entrada e na leitura, sem renomear registro gravado.
 */
export function cleanUsageCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function requireOrganizationId(value: unknown): string {
  const organizationId = cleanUsageCopyText(value);
  if (!organizationId) {
    throw new Error('organizationId é obrigatório para consultar o consumo de IA.');
  }
  return organizationId;
}

function cleanNumber(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(cleanUsageCopyText(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function cleanLimit(value: unknown): number {
  const parsed = cleanNumber(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return MAX_USAGE_LOG_ROWS;
  return Math.min(Math.floor(parsed), MAX_USAGE_LOG_ROWS);
}

function cleanDate(value: unknown): Date {
  if (value instanceof Date) return value;
  const parsed = new Date(cleanUsageCopyText(value));
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
}

export class PrismaUsageRepository implements UsageRepository {
  async findLogsSince(
    organizationId: string,
    since: Date,
    limit: number = MAX_USAGE_LOG_ROWS,
  ): Promise<UsageLogRow[]> {
    const rows = await prisma.aILog.findMany({
      where: { organizationId: requireOrganizationId(organizationId), createdAt: { gte: since } },
      select: { createdAt: true, tokens: true, cost: true, latencyMs: true },
      orderBy: { createdAt: 'asc' },
      take: cleanLimit(limit),
    });
    return rows.map((row) => ({
      createdAt: cleanDate(row.createdAt),
      tokens: cleanNumber(row.tokens),
      cost: cleanNumber(row.cost),
      latencyMs: cleanNumber(row.latencyMs),
    }));
  }

  async groupByDay(organizationId: string, since: Date): Promise<UsagePoint[]> {
    const cleanOrganizationId = requireOrganizationId(organizationId);
    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const rows = await prisma.$queryRaw<
      Array<{ day: string; tokens: number | bigint; cost: number; calls: number | bigint }>
    >(Prisma.sql`
      SELECT
        to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
        COALESCE(SUM("tokens"), 0)::int AS tokens,
        COALESCE(SUM("cost"), 0)::float8 AS cost,
        COUNT(*)::int AS calls
      FROM "AILog"
      WHERE "organizationId" = ${cleanOrganizationId}
        AND "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    return rows.map((row) => ({
      day: cleanUsageCopyText(row.day),
      tokens: cleanNumber(row.tokens),
      cost: cleanNumber(row.cost),
      calls: cleanNumber(row.calls),
    }));
  }

  async groupByModel(organizationId: string, since: Date): Promise<UsageByModelRow[]> {
    const rows = await prisma.aILog.groupBy({
      by: ['model'],
      where: { organizationId: requireOrganizationId(organizationId), createdAt: { gte: since } },
      _sum: { tokens: true, cost: true },
      _avg: { latencyMs: true },
      _count: { _all: true },
    });

    return rows.map((row) => ({
      model: cleanUsageCopyText(row.model),
      tokens: cleanNumber(row._sum.tokens),
      cost: cleanNumber(row._sum.cost),
      calls: cleanNumber(row._count._all),
      avgLatencyMs: Math.round(cleanNumber(row._avg.latencyMs)),
    }));
  }

  async groupByPrompt(organizationId: string, since: Date): Promise<UsageByPromptRow[]> {
    const rows = await prisma.aILog.groupBy({
      by: ['promptId'],
      where: { organizationId: requireOrganizationId(organizationId), createdAt: { gte: since } },
      _sum: { tokens: true, cost: true },
      _count: { _all: true },
    });

    return rows.map((row) => ({
      promptId: cleanUsageCopyText(row.promptId) || null,
      tokens: cleanNumber(row._sum.tokens),
      cost: cleanNumber(row._sum.cost),
      calls: cleanNumber(row._count._all),
    }));
  }

  async sumCostSince(organizationId: string, since: Date): Promise<number> {
    const result = await prisma.aILog.aggregate({
      where: { organizationId: requireOrganizationId(organizationId), createdAt: { gte: since } },
      _sum: { cost: true },
    });
    return cleanNumber(result._sum.cost);
  }

  async countUnattributed(since: Date): Promise<number> {
    const count = await prisma.aILog.count({
      where: { organizationId: null, createdAt: { gte: since } },
    });
    return cleanNumber(count);
  }
}

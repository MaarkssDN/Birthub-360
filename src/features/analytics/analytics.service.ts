import type { LeadStatus as PrismaLeadStatus } from '@prisma/client';
import { fromPrismaLeadStatus } from '../../lib/enumMap.js';
import { prisma, runInTransaction } from '../../lib/prisma.js';
import { connection } from '../../lib/queue/redis.js';
import type { OverviewMetrics } from '../../shared/contracts/analytics.contract.js';
import {
  brazilMonthKey,
  brazilMonthRange,
  shiftBrazilMonth,
} from '../../shared/time/brazilCalendar.js';

/** Filtro base (`organizationId` + soft-delete) repassado do overview às sub-consultas privadas —
 * mesmo formato usado em `lead.groupBy`/`activity.findMany`, nunca outro filtro. */
type AnalyticsScope = { organizationId: string; deletedAt: null };

/** Ordem real do funil comercial — usada para o gráfico e para a conversão etapa a etapa. */
export const FUNNEL_STAGES = [
  'Lead_Recebido',
  'Cadencia_Iniciada',
  'Qualificacao_SDR',
  'Reuniao_Agendada',
  'Nova_Oportunidade',
  'Proposta_Enviada',
  'Call_Visita_Agendada',
] as const;

const WON: PrismaLeadStatus = 'Negocios_Ganhos';
const LOST: PrismaLeadStatus = 'Negocios_Perdidos';
const DESQUALIFICADO: PrismaLeadStatus = 'Lead_Desqualificado';
const PILOT_CANCELLED_STATUSES: PrismaLeadStatus[] = [
  'Piloto_Birthub360_Profile_Cancelado',
  'Piloto_Logistico_Cancelado',
];
const CLOSED_LOST_STATUSES: PrismaLeadStatus[] = [
  LOST,
  DESQUALIFICADO,
  ...PILOT_CANCELLED_STATUSES,
];

export type { OverviewMetrics };

export interface DistributionSlice {
  label: string;
  count: number;
}

export interface FunnelStage extends DistributionSlice {
  /** Conversão desta etapa em relação à etapa anterior, em %. `null` na primeira etapa. */
  conversionFromPrevious: number | null;
}

export interface MonthlyPoint {
  /** Mês no formato YYYY-MM, para o frontend formatar como preferir. */
  month: string;
  created: number;
  won: number;
  lost: number;
}

export interface AnalyticsDashboard {
  overview: OverviewMetrics;
  funnel: FunnelStage[];
  byTemperature: DistributionSlice[];
  bySource: DistributionSlice[];
  byOwner: Array<DistributionSlice & { won: number }>;
  activitiesByType: DistributionSlice[];
  activitiesByStatus: DistributionSlice[];
  monthly: MonthlyPoint[];
  tmqMetric: number | null;
  lostReasons: DistributionSlice[];
  callHeatmap: { dayOfWeek: number; hour: number; count: number }[];
  performanceReport: {
    agent: string;
    isAi: boolean;
    leadsAssigned: number;
    leadsQualified: number;
    conversionRate: number;
  }[];
  isEmpty: boolean;
}

function startOfCurrentMonth(now: Date): Date {
  return brazilMonthRange(brazilMonthKey(now)).start;
}

/** Primeiro dia do mês, `monthsBack` meses atrás, sempre segundo Brasília. */
function startOfMonthsAgo(now: Date, monthsBack: number): Date {
  return brazilMonthRange(shiftBrazilMonth(brazilMonthKey(now), -monthsBack)).start;
}

function monthKey(date: Date): string {
  return brazilMonthKey(date);
}

export class AnalyticsService {
  async overview(organizationId: string, now = new Date()): Promise<OverviewMetrics> {
    const monthStart = startOfCurrentMonth(now);
    const scope = { organizationId, deletedAt: null };
    const closedStatuses = [WON, ...CLOSED_LOST_STATUSES];

    // FIX-QUERY-9-20261216 (Cora 16, lote 42): overview fazia 13 consultas, 7 delas sobre
    // Lead com filtros sobrepostos. Agora: 1 groupBy status (total/abertos/ganhos), 1
    // groupBy status do mês (fechados/perdidos) e 1 aggregate único dos abertos
    // (_avg score ignora null, _sum amount ignora null, _count amount conta não-null —
    // mesma semântica dos 3 aggregates/counts anteriores). 13 → 8 consultas.
    const [
      totalCompanies,
      totalContacts,
      totalActivities,
      pendingActivities,
      overdueActivities,
      leadStatusRows,
      leadMonthRows,
      openAggregate,
    ] = await Promise.all([
      prisma.company.count({ where: scope }),
      prisma.contact.count({ where: scope }),
      prisma.activity.count({ where: scope }),
      prisma.activity.count({ where: { ...scope, status: 'Pendente' } }),
      prisma.activity.count({ where: { ...scope, status: 'Pendente', date: { lt: now } } }),
      prisma.lead.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
      prisma.lead.groupBy({
        by: ['status'],
        where: { ...scope, status: { in: closedStatuses }, closedAt: { gte: monthStart } },
        _count: { _all: true },
      }),
      prisma.lead.aggregate({
        where: { ...scope, status: { notIn: closedStatuses } },
        _avg: { score: true },
        _sum: { amount: true },
        _count: { amount: true },
      }),
    ]);

    const countOf = (
      rows: Array<{ status: PrismaLeadStatus; _count: { _all: number } }>,
      statuses: PrismaLeadStatus[],
    ) =>
      rows
        .filter((row) => statuses.includes(row.status))
        .reduce((sum, row) => sum + row._count._all, 0);

    const totalLeadsEver = leadStatusRows.reduce((sum, row) => sum + row._count._all, 0);
    const wonEver = countOf(leadStatusRows, [WON]);
    const openLeads = totalLeadsEver - countOf(leadStatusRows, closedStatuses);
    const closedThisMonth = countOf(leadMonthRows, [WON]);
    const lostThisMonth = countOf(leadMonthRows, CLOSED_LOST_STATUSES);

    return {
      totalCompanies,
      totalContacts,
      totalLeads: openLeads,
      totalActivities,
      pendingActivities,
      overdueActivities,
      closedThisMonth,
      lostThisMonth,
      conversionRate: totalLeadsEver > 0 ? (wonEver / totalLeadsEver) * 100 : 0,
      averageScore: openAggregate._avg.score ?? null,
      pipelineValue: openAggregate._count.amount > 0 ? (openAggregate._sum.amount ?? 0) : null,
    };
  }

  async funnel(organizationId: string): Promise<FunnelStage[]> {
    const rows = await prisma.lead.groupBy({
      by: ['status'],
      where: { organizationId, deletedAt: null },
      _count: { _all: true },
    });

    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.status as string, row._count._all);

    const orderedStages = [...FUNNEL_STAGES];
    const cumulative = orderedStages.map((_stage, index) => {
      const downstream = orderedStages
        .slice(index)
        .reduce((sum, s) => sum + (counts.get(s) ?? 0), 0);
      return downstream + (counts.get(WON) ?? 0);
    });

    return orderedStages.map((stage, index) => ({
      label: fromPrismaLeadStatus(stage),
      count: cumulative[index],
      conversionFromPrevious:
        index === 0 || cumulative[index - 1] === 0
          ? null
          : (cumulative[index] / cumulative[index - 1]) * 100,
    }));
  }

  async monthly(organizationId: string, months = 6, now = new Date()): Promise<MonthlyPoint[]> {
    const since = startOfMonthsAgo(now, months - 1);

    // FIX-QUERY-8-20261216 (Cora 16, lote 37): antes carregava TODOS os leads criados e
    // fechados da janela (sem teto) para bucketizar por mês em memória. Agora duas
    // agregações SQL (criados por createdAt; ganhos/perdidos por closedAt) voltam no
    // máximo `months` linhas cada. Mês de Brasília = instante UTC - 3h (mesma regra de
    // brazilCalendar/brazilMonthKey). Enum com valor real do banco (@map).
    const { createdRows, closedRows } = await runInTransaction(
      async (tx) => {
        const createdRows = await tx.$queryRaw<Array<{ month: string; count: number }>>`
          SELECT
            to_char("createdAt" - INTERVAL '3 hours', 'YYYY-MM') AS "month",
            COUNT(*)::int AS "count"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
            AND "createdAt" >= ${since}
          GROUP BY 1
          ORDER BY 1
        `;
        const closedRows = await tx.$queryRaw<
          Array<{ month: string; won: number; lost: number }>
        >`
          SELECT
            to_char("closedAt" - INTERVAL '3 hours', 'YYYY-MM') AS "month",
            COUNT(*) FILTER (WHERE "status" = 'Negócios Ganhos'::"LeadStatus")::int AS "won",
            COUNT(*) FILTER (
              WHERE "status" IN (
                'Negócios Perdidos'::"LeadStatus",
                'Lead Desqualificado'::"LeadStatus"
              )
            )::int AS "lost"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
            AND "status" IN (
              'Negócios Ganhos'::"LeadStatus",
              'Negócios Perdidos'::"LeadStatus",
              'Lead Desqualificado'::"LeadStatus"
            )
            AND "closedAt" >= ${since}
          GROUP BY 1
          ORDER BY 1
        `;
        return { createdRows, closedRows };
      },
      { organizationId },
    );

    const buckets = new Map<string, MonthlyPoint>();
    for (let i = months - 1; i >= 0; i--) {
      const key = monthKey(startOfMonthsAgo(now, i));
      buckets.set(key, { month: key, created: 0, won: 0, lost: 0 });
    }

    for (const row of createdRows) {
      const bucket = buckets.get(row.month);
      if (bucket) bucket.created = Number(row.count);
    }
    for (const row of closedRows) {
      const bucket = buckets.get(row.month);
      if (!bucket) continue;
      bucket.won = Number(row.won);
      bucket.lost = Number(row.lost);
    }

    return [...buckets.values()];
  }

  async dashboard(
    organizationId: string,
    months = 6,
    now = new Date(),
  ): Promise<AnalyticsDashboard> {
    const cacheKey = `analytics:dash:${organizationId}:${months}`;
    if (connection) {
      try {
        const cached = await connection.get(cacheKey);
        if (cached) return JSON.parse(cached);
      } catch {
        // Falha de cache não impede leitura do banco.
      }
    }

    const scope = { organizationId, deletedAt: null };

    const [
      overview,
      funnel,
      monthly,
      leadDistributions,
      byOwner,
      activityDistributions,
      performanceReport,
      heatmap,
      tmqMetric,
    ] = await Promise.all([
      this.overview(organizationId, now),
      this.funnel(organizationId),
      this.monthly(organizationId, months, now),
      this.leadDistributions(organizationId),
      this.ownerDistribution(organizationId),
      this.activityDistributions(organizationId),
      this.performanceReport(organizationId, scope),
      this.callHeatmap(organizationId, scope),
      this.tmqMetric(organizationId, scope),
    ]);

    const isEmpty =
      overview.totalCompanies === 0 &&
      overview.totalContacts === 0 &&
      overview.totalActivities === 0 &&
      funnel.every((stage) => stage.count === 0);

    const result = {
      overview,
      funnel,
      monthly,
      byTemperature: leadDistributions.byTemperature,
      bySource: leadDistributions.bySource,
      byOwner,
      activitiesByType: activityDistributions.byType,
      activitiesByStatus: activityDistributions.byStatus,
      lostReasons: leadDistributions.lostReasons,
      performanceReport,
      callHeatmap: heatmap,
      tmqMetric,
      isEmpty,
    };

    if (connection) {
      try {
        await connection.setex(cacheKey, 60, JSON.stringify(result));
      } catch {
        // Falha de gravação de cache é não-fatal.
      }
    }

    return result;
  }

  private async leadDistributions(organizationId: string) {
    // FIX-QUERY-13-20261216 (Cora 16): temperatura, origem e motivos de perda eram
    // 3 groupBy sobre Lead; 1 consulta UNION ALL devolve as três distribuições.
    const rows = await runInTransaction(
      (tx) =>
        tx.$queryRaw<Array<{ dimension: string; label: string | null; count: number }>>`
          SELECT 'temperature' AS "dimension", "temperature"::text AS "label",
                 COUNT(*)::int AS "count"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "temperature"
          UNION ALL
          SELECT 'source' AS "dimension", "source" AS "label", COUNT(*)::int AS "count"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "source"
          UNION ALL
          SELECT 'lossReason' AS "dimension", "lossReason" AS "label",
                 COUNT(*)::int AS "count"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
            AND "status" IN (
              'Negócios Perdidos'::"LeadStatus",
              'Lead Desqualificado'::"LeadStatus",
              'Piloto Birthub 360 Profile - Cancelado'::"LeadStatus",
              'Piloto Logístico - Cancelado'::"LeadStatus"
            )
          GROUP BY "lossReason"
        `,
      { organizationId },
    );

    const pick = (dimension: string, fallbackLabel: string): DistributionSlice[] =>
      rows
        .filter((row) => row.dimension === dimension)
        .map((row) => ({
          label: row.label == null || row.label === '' ? fallbackLabel : row.label,
          count: Number(row.count),
        }))
        .sort((a, b) => b.count - a.count);

    return {
      byTemperature: pick('temperature', 'Sem temperatura'),
      bySource: pick('source', 'Origem não informada'),
      lostReasons: pick('lossReason', 'Sem motivo registrado'),
    };
  }

  private async activityDistributions(organizationId: string) {
    // FIX-QUERY-12-20261216 (Cora 16, lote 50): distribuições por tipo e por status
    // eram 2 groupBy sobre Activity; 1 consulta UNION ALL devolve as duas. O texto do
    // enum no banco já é o rótulo da UI (@map), mesmo resultado de fromPrisma*.
    const rows = await runInTransaction(
      (tx) =>
        tx.$queryRaw<Array<{ dimension: string; label: string; count: number }>>`
          SELECT 'type' AS "dimension", "type"::text AS "label", COUNT(*)::int AS "count"
          FROM "Activity"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "type"
          UNION ALL
          SELECT 'status' AS "dimension", "status"::text AS "label", COUNT(*)::int AS "count"
          FROM "Activity"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "status"
        `,
      { organizationId },
    );

    const pick = (dimension: string): DistributionSlice[] =>
      rows
        .filter((row) => row.dimension === dimension)
        .map((row) => ({ label: row.label, count: Number(row.count) }))
        .sort((a, b) => b.count - a.count);

    return { byType: pick('type'), byStatus: pick('status') };
  }

  private async ownerDistribution(organizationId: string) {
    // FIX-QUERY-11-20261216 (Cora 16): owner total + ganhos por owner eram 2 groupBy;
    // 1 agregação SQL com COUNT FILTER devolve os dois (top 10 segue em memória).
    const rows = await runInTransaction(
      (tx) =>
        tx.$queryRaw<Array<{ owner: string | null; count: number; won: number }>>`
          SELECT
            "owner",
            COUNT(*)::int AS "count",
            COUNT(*) FILTER (WHERE "status" = 'Negócios Ganhos'::"LeadStatus")::int AS "won"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "owner"
        `,
      { organizationId },
    );

    return rows
      .map((row) => ({
        label: row.owner || 'Sem responsável',
        count: Number(row.count),
        won: Number(row.won),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }

  private async performanceReport(organizationId: string, scope: AnalyticsScope) {
    void scope;
    // FIX-QUERY-10-20261216 (Cora 16, lote 44): dois groupBy sequenciais por owner
    // (total + qualificados) viram 1 agregação SQL com COUNT FILTER. Qualificado =
    // status fora de Lead_Recebido/Cadencia_Iniciada/Lead_Desqualificado (valores @map).
    const rows = await runInTransaction(
      (tx) =>
        tx.$queryRaw<Array<{ owner: string | null; assigned: number; qualified: number }>>`
          SELECT
            "owner",
            COUNT(*)::int AS "assigned",
            COUNT(*) FILTER (
              WHERE "status" NOT IN (
                'Lead Recebido'::"LeadStatus",
                'Cadência Iniciada'::"LeadStatus",
                'Lead Desqualificado'::"LeadStatus"
              )
            )::int AS "qualified"
          FROM "Lead"
          WHERE "organizationId" = ${organizationId}
            AND "deletedAt" IS NULL
          GROUP BY "owner"
        `,
      { organizationId },
    );

    return rows
      .map((row) => {
        const owner = row.owner || 'Sem Dono';
        const assigned = Number(row.assigned);
        const qualified = Number(row.qualified);
        return {
          agent: owner,
          isAi: owner.includes('IA') || owner.includes('SDR'),
          leadsAssigned: assigned,
          leadsQualified: qualified,
          conversionRate: assigned > 0 ? (qualified / assigned) * 100 : 0,
        };
      })
      .sort((a, b) => b.leadsQualified - a.leadsQualified);
  }

  private async callHeatmap(organizationId: string, scope: AnalyticsScope) {
    // FIX-QUERY-7-20261215 (Cora 16): antes carregava TODAS as atividades 'Ligacao' da
    // organização (histórico inteiro, sem teto) para montar o heatmap 7x24 em memória.
    // Agora a agregação roda no banco e voltam no máximo 168 linhas. Equivalência com o
    // cálculo anterior: createdAt (UTC) - 3h, dia da semana/hora sobre o instante deslocado.
    // Filtro explícito de tenant + soft-delete além da RLS; valor do enum no banco é
    // 'Ligação' (@map), não o nome Prisma 'Ligacao'.
    const rows = await runInTransaction(
      (tx) =>
        tx.$queryRaw<Array<{ dayOfWeek: number; hour: number; count: number }>>`
      SELECT
        EXTRACT(DOW FROM ("createdAt" - INTERVAL '3 hours'))::int AS "dayOfWeek",
        EXTRACT(HOUR FROM ("createdAt" - INTERVAL '3 hours'))::int AS "hour",
        COUNT(*)::int AS "count"
      FROM "Activity"
      WHERE "organizationId" = ${organizationId}
        AND "deletedAt" IS NULL
        AND "type" = 'Ligação'::"ActivityType"
      GROUP BY 1, 2
      ORDER BY 1, 2
    `,
      { organizationId },
    );
    void scope;
    return rows.map((row) => ({
      dayOfWeek: Number(row.dayOfWeek),
      hour: Number(row.hour),
      count: Number(row.count),
    }));
  }

  private async tmqMetric(_organizationId: string, _scope: AnalyticsScope): Promise<number | null> {
    return null;
  }
}

export const analyticsService = new AnalyticsService();

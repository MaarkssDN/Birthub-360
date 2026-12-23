import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import {
  fromPrismaActivityStatus,
  fromPrismaActivityType,
  fromPrismaCompanyStatus,
  fromPrismaLeadStatus,
  toPrismaActivityStatus,
  toPrismaActivityType,
} from '../../../lib/enumMap.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  type ActivityStatus,
  type ActivityType,
  activitySchema,
} from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { automationEngine } from '../../automations/automation.engine.js';
import type { ActivityListFilters } from '../domain/Activity.js';
import { civilDateInZone, civilDayRangeUtc, parseActivityDate } from '../domain/activityDate.js';
import {
  cleanActivityId,
  cleanActivityListFilter,
  cleanActivityOrganizationId,
} from '../domain/activityListFilter.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';
import { assertRealOwner } from '../domain/ownerGuard.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';
import { assertActivityLeadInTenant } from '../infra/leadOwnership.js';

function serializeActivity<
  T extends {
    type: string;
    status: string;
    lead?: { status: string; company?: { status: string } | null } | null;
  },
>(activity: T): T & { type: ActivityType; status: ActivityStatus } {
  return {
    ...activity,
    type: fromPrismaActivityType(activity.type),
    status: fromPrismaActivityStatus(activity.status),
    ...(activity.lead
      ? {
          lead: {
            ...activity.lead,
            status: fromPrismaLeadStatus(activity.lead.status),
            ...(activity.lead.company
              ? {
                  company: {
                    ...activity.lead.company,
                    status: fromPrismaCompanyStatus(activity.lead.company.status),
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

/**
 * Ordem da agenda: dia civil, horário de parede e desempate estável por id.
 * Só `date` deixava atividades do mesmo dia (date = meia-noite civil, time
 * separado) em ordem indefinida do Postgres — lista/calendário fora de hora
 * e paginação skip/take podendo repetir ou pular registros entre páginas.
 * Sem horário (time null) vai por último no dia.
 */
const ACTIVITY_ORDER_BY: Prisma.ActivityOrderByWithRelationInput[] = [
  { date: 'asc' },
  { time: { sort: 'asc', nulls: 'last' } },
  { id: 'asc' },
];

export type { ActivityListFilters };

export class ActivityService {
  async findAll(
    rawOrganizationId: string,
    dateStr?: string,
    page: number = 1,
    limit: number = 50,
    filters: ActivityListFilters = {},
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // deletedAt: null — este serviço alimenta tools de IA (opsTools/aiPendingAction) e antes
    // devolvia atividades soft-deletadas pelo repositório (handoff 45 item 3).
    const where: Prisma.ActivityWhereInput = { organizationId, deletedAt: null };
    const cleanedDate = cleanActivityListFilter(dateStr);
    if (dateStr && !cleanedDate) throw new AppError('Data inválida.', 400);
    if (cleanedDate) {
      const dateStr = cleanedDate;
      const civilRange = civilDayRangeUtc(dateStr);
      if (civilRange) {
        where.date = civilRange;
      } else {
        // Mesmo tratamento do PrismaActivityRepository: data inválida é 400
        // honesto (antes o Invalid Date ia ao Prisma e virava 500) e instante
        // ISO recorta pelo dia civil de São Paulo, não pelo fuso do servidor
        // (UTC em produção desalinhava a janela da tools de IA).
        const searchDate = new Date(dateStr);
        if (Number.isNaN(searchDate.getTime())) throw new AppError('Data inválida.', 400);
        where.date = civilDayRangeUtc(civilDateInZone(searchDate)) ?? undefined;
      }
    }
    // Filtro com bordas ou artefato de cópia invisível/fullwidth (tool
    // de IA colando de planilha/PDF) nunca casava e só-branco virava
    // recorte vazio silencioso — mesma limpeza/400 do
    // PrismaActivityRepository; presente exige não-branco.
    const leadId = cleanActivityListFilter(filters.leadId);
    if (filters.leadId !== undefined && !leadId) {
      throw new AppError('leadId de atividade inválido.', 400);
    }
    if (leadId) where.leadId = leadId;
    // Mesmo guard do PrismaActivityRepository: status/type fora do rótulo
    // mapeava para undefined e o Prisma ignorava o filtro em silêncio —
    // a tool de IA recebia a agenda inteira fingindo recorte aplicado.
    const status = cleanActivityListFilter(filters.status);
    if (filters.status !== undefined) {
      if (!status || !(ACTIVITY_STATUS as readonly string[]).includes(status)) {
        throw new AppError('Status de atividade inválido.', 400);
      }
      where.status = toPrismaActivityStatus(
        status as ActivityStatus,
      ) as unknown as Prisma.ActivityWhereInput['status'];
    }
    const type = cleanActivityListFilter(filters.type);
    if (filters.type !== undefined) {
      if (!type || !(ACTIVITY_TYPE as readonly string[]).includes(type)) {
        throw new AppError('Tipo de atividade inválido.', 400);
      }
      where.type = toPrismaActivityType(
        type as ActivityType,
      ) as unknown as Prisma.ActivityWhereInput['type'];
    }

    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 200) : 50;
    const skip = (safePage - 1) * safeLimit;

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [activities, total] = await prisma.$transaction([
      prisma.activity.findMany({
        where,
        include: { lead: { include: { company: true, contact: true } } },
        orderBy: ACTIVITY_ORDER_BY,
        skip,
        take: safeLimit,
      }),
      prisma.activity.count({ where }),
    ]);

    return {
      data: activities.map(serializeActivity),
      meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) },
    };
  }

  /**
   * Atividades num intervalo fechado-aberto [from, to). O calendário carrega o mês inteiro de
   * uma vez — buscar dia a dia seriam ~35 requisições para montar uma grade.
   *
   * As datas chegam como ISO do frontend; `to` é exclusivo para o chamador poder passar o
   * primeiro instante do dia seguinte sem se preocupar com milissegundos de borda.
   */
  async findRange(rawOrganizationId: string, fromStr: string, toStr: string) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const from = new Date(cleanActivityListFilter(fromStr) ?? '');
    const to = new Date(cleanActivityListFilter(toStr) ?? '');
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new AppError('Intervalo de datas inválido.', 400);
    }
    if (from >= to) throw new AppError('A data inicial deve ser anterior à final.', 400);
    // Mesmo teto do ActivityUseCases/PrismaActivityRepository: sem ele, um
    // intervalo de anos materializava a agenda inteira do tenant (com
    // lead/company/contact) numa resposta, sem limite de linhas.
    const MAX_RANGE_MS = 92 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw new AppError('Intervalo máximo de agenda é de 92 dias.', 400);
    }

    const activities = await prisma.activity.findMany({
      where: { organizationId, deletedAt: null, date: { gte: from, lt: to } },
      include: { lead: { include: { company: true, contact: true } } },
      orderBy: ACTIVITY_ORDER_BY,
      take: 2000,
    });
    return activities.map(serializeActivity);
  }

  async create(rawOrganizationId: string, data: z.infer<typeof activitySchema>) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const validated = activitySchema.parse(data);
    assertRealOwner(validated.owner);
    // Mesmo guard do repositório: leadId cross-tenant/soft-deletado não pode ser gravado.
    await assertActivityLeadInTenant(organizationId, validated.leadId);
    const { recurrence, ...base } = validated;
    const dates = recurrence ? expandRecurrenceDates(base.date, recurrence) : [base.date];
    let first: ReturnType<typeof serializeActivity> | undefined;
    for (const occurrenceDate of dates) {
      const created = await this.createOccurrence(organizationId, base, occurrenceDate);
      first ??= created;
    }
    return recurrence ? { ...first, recurrenceOccurrences: dates.length } : first;
  }

  private async createOccurrence(
    rawOrganizationId: string,
    validated: Omit<z.infer<typeof activitySchema>, 'recurrence'>,
    date: string,
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const activityDate = parseActivityDate(date);
    // Activity + TimelineEvent na mesma transação (runInTransaction — parecer 15 #40 L1, B1 do
    // despacho-09): antes eram awaits soltos — se o timeline falhasse, a Activity ficava gravada
    // sem evento. Sem `prisma.$transaction` no client global (escapa do tx/RLS).
    const activity = await runInTransaction(
      async (tx) => {
        const created = await tx.activity.create({
          data: {
            // Allowlist: spread deixava injetar organizationId/deletedAt/recurrence.
            owner: validated.owner,
            time: validated.time ?? null,
            observations: validated.observations ?? null,
            leadId: validated.leadId,
            type: toPrismaActivityType(
              validated.type,
            ) as unknown as Prisma.ActivityCreateInput['type'],
            status: toPrismaActivityStatus(
              validated.status,
            ) as unknown as Prisma.ActivityCreateInput['status'],
            organizationId,
            date: activityDate,
          },
        });
        await tx.timelineEvent.create({
          data: {
            type: 'activity',
            description: `Atividade '${validated.type}' agendada para ${activityDate.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
            leadId: validated.leadId,
          },
        });
        return created;
      },
      { organizationId },
    );
    return serializeActivity(activity);
  }

  async update(
    rawOrganizationId: string,
    rawId: string,
    data: Partial<z.infer<typeof activitySchema>>,
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const id = cleanActivityId(rawId);
    // deletedAt no pre-check: PUT não pode mais editar/"ressuscitar" atividade soft-deletada.
    const currentActivity = await prisma.activity.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!currentActivity) throw new AppError('Activity not found', 404);
    // Este serviço alimenta tools de IA (opsTools/aiPendingAction) fora da
    // rota zod: sem parse, owner só-espaços gravava dono em branco (some de
    // lembretes/iCal), time "99:99" derrubava o feed e status/type fora do
    // enum mapeavam para undefined e o update virava sucesso sem efeito.
    // Mesmo schema do PUT que o ActivityUseCases já aplica (FIX-AGENDA-27);
    // recorrência só existe na criação, descartá-la em silêncio era falso
    // sucesso — 400 antes do parse, como no use case.
    if (data.recurrence) {
      throw new AppError('Recorrência só pode ser definida na criação da atividade.', 400);
    }
    const validated = activityUpdateSchema.parse(data);
    if (validated.owner) assertRealOwner(validated.owner);
    if (Object.keys(validated).length === 0) {
      throw new AppError('Nenhum campo para atualizar.', 400);
    }
    if (validated.leadId) await assertActivityLeadInTenant(organizationId, validated.leadId);

    // Allowlist (recurrence só vale na criação; spread injetaria campos fora do contrato).
    const updateData: Prisma.ActivityUpdateInput = {};
    if (validated.owner !== undefined) updateData.owner = validated.owner;
    if (validated.time !== undefined) updateData.time = validated.time;
    if (validated.observations !== undefined) updateData.observations = validated.observations;
    if (validated.leadId !== undefined) updateData.leadId = validated.leadId;
    if (validated.date) updateData.date = parseActivityDate(validated.date);
    if (validated.type)
    const {
      id: _i,
      organizationId: _o,
      deletedAt: _d,
      ...safeData
    } = data as Record<string, unknown>;
    const updateData: Prisma.ActivityUpdateInput = { ...safeData } as Prisma.ActivityUpdateInput;
    if (data.date) updateData.date = parseActivityDate(data.date);
    if (data.type)
      updateData.type = toPrismaActivityType(
        validated.type,
      ) as unknown as Prisma.ActivityUpdateInput['type'];
    if (validated.status)
      updateData.status = toPrismaActivityStatus(
        validated.status,
      ) as unknown as Prisma.ActivityUpdateInput['status'];

    // organizationId também no `where` do update em si (mesmo padrão de PrismaLeadRepository)
    // — hardening, não corrige falha explorável (pré-check acima + RLS já bloqueiam).
    const statusChanged = !!validated.status && updateData.status !== currentActivity.status;
    // Update + TimelineEvent (quando o status muda) na mesma transação (runInTransaction — B1 do
    // despacho-09). Antes o update ja estava gravado quando o timeline falhava, deixando status
    // novo sem evento. `prisma.$transaction` no client global é proibido (escapa do tx/RLS).
    const activity = await runInTransaction(
      async (tx) => {
        const updated = await tx.activity.update({
          where: { id, organizationId, deletedAt: null },
          data: updateData,
          where: { id, organizationId },
          // FIX-LEADS-TENANT-3: sem transferência de tenant/soft-delete via payload.
          data: {
            ...updateData,
            id: undefined,
            organizationId: undefined,
            deletedAt: undefined,
            deletedBy: undefined,
            deleteReason: undefined,
          },
        });
        if (statusChanged) {
          await tx.timelineEvent.create({
            data: {
              type: 'activity',
              description: `Status da atividade '${fromPrismaActivityType(currentActivity.type)}' alterado para '${validated.status}'`,
              leadId: currentActivity.leadId,
            },
          });
        }
        return updated;
      },
      { organizationId },
    );

    if (statusChanged) {
      // Gatilho de automação. Sem await: automação é efeito colateral e não pode atrasar nem
      // derrubar a conclusão da atividade em si. Achado real (auditoria de release-readiness,
      // error-resilience): o catch engolia qualquer falha real do motor de automação (ex.: regra
      // mal configurada, erro de banco) sem log algum — logar aqui não atrasa a resposta (a
      // Promise já roda em paralelo, sem await) nem muda o comportamento best-effort.
      if (validated.status === 'Concluída') {
        void automationEngine
          .handle({
            organizationId,
            trigger: 'Atividade concluída',
            entity: 'Activity',
            entityId: id,
            data: {
              type: fromPrismaActivityType(currentActivity.type),
              owner: currentActivity.owner,
              leadId: currentActivity.leadId,
            },
          })
          .catch((err) => {
            logger.error(
              { err, organizationId, activityId: id },
              'Falha ao disparar automação de "Atividade concluída" (best-effort, atividade já foi salva).',
            );
          });
      }
    }
    return serializeActivity(activity);
  }

  async delete(rawOrganizationId: string, rawId: string) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const id = cleanActivityId(rawId);
    // Soft delete — mesmo comportamento do PrismaActivityRepository. O hard delete anterior
    // divergía do repositório e apagava a trilha que o soft delete (Onda 2, Agente 11) preserva.
    const existing = await prisma.activity.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!existing) throw new AppError('Activity not found', 404);
    const { count } = await prisma.activity.updateMany({
    return prisma.activity.update({
      where: { id, organizationId, deletedAt: null },
      where: { id, organizationId },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw new AppError('Activity not found', 404);
    return prisma.activity.findFirstOrThrow({ where: { id, organizationId } });
  }
}
export const activityService = new ActivityService();

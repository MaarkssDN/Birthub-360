import type { Prisma } from '@prisma/client';
import {
  fromPrismaActivityStatus,
  fromPrismaActivityType,
  fromPrismaCompanyStatus,
  fromPrismaLeadStatus,
  toPrismaActivityStatus,
  toPrismaActivityType,
} from '../../../lib/enumMap.js';
import { prisma } from '../../../lib/prisma.js';
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  type ActivityStatus,
  type ActivityType,
} from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  Activity,
  ActivityListFilters,
  ActivityPage,
  ActivityRepository,
} from '../domain/Activity.js';
import {
  civilDateInZone,
  civilDayRangeUtc,
  parseActivityDate,
} from '../domain/activityDate.js';
import {
  cleanActivityId,
  cleanActivityListFilter,
  cleanActivityOrganizationId,
} from '../domain/activityListFilter.js';
import { assertActivityLeadInTenant } from './leadOwnership.js';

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

/** leadId/status/type da listagem — mesmo recorte na paginada e no intervalo. */
function applyListFilters(where: Prisma.ActivityWhereInput, filters: ActivityListFilters): void {
  // Chamador interno/IA chega direto aqui, sem a limpeza do controller:
  // filtro com bordas ou artefato de cópia invisível/fullwidth nunca
  // casava/validava e só-branco virava recorte vazio silencioso.
  // Presente exige não-branco (FIX-AGENDA-30/34).
  const leadId = cleanActivityListFilter(filters.leadId);
  if (filters.leadId !== undefined && !leadId) {
    throw new AppError('leadId de atividade inválido.', 400);
  }
  if (leadId) where.leadId = leadId;
  // O filtro chega com o RÓTULO ("Concluída", "E-mail"); o Prisma só conhece o identificador do
  // enum — passar o rótulo cru fazia todo `?status=`/`?type=` virar 500 (validação do cliente).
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
}

/**
 * Fronteira do adaptador (FIX-AGENDA-46): chamador direto aqui não passa
 * pelo use case/serviço (tenant/id, FIX-AGENDA-37/45) nem pelo schema da
 * escrita (FIX-AGENDA-33/35) — tenant/id/leadId fullwidth/invisível
 * consultavam fantasma, type/status em variante mapeavam para undefined
 * no enum e owner/time em variante gravavam incasáveis. Mesma limpeza dos
 * filtros; só-invisível é 400 nos obrigatórios e ausente (null/'') nos
 * opcionais. Observação é texto livre: só invisível sai (FIX-AGENDA-38).
 */
function cleanLeadId(leadId: string): string {
  const cleaned = cleanActivityListFilter(leadId) ?? '';
  if (!cleaned) throw new AppError('leadId de atividade inválido.', 400);
  return cleaned;
}

function cleanActivityType(type: ActivityType): ActivityType {
  const cleaned = cleanActivityListFilter(type) ?? '';
  if (!(ACTIVITY_TYPE as readonly string[]).includes(cleaned)) {
    throw new AppError('Tipo de atividade inválido.', 400);
  }
  return cleaned as ActivityType;
}

function cleanActivityStatusLabel(status: ActivityStatus): ActivityStatus {
  const cleaned = cleanActivityListFilter(status) ?? '';
  if (!(ACTIVITY_STATUS as readonly string[]).includes(cleaned)) {
    throw new AppError('Status de atividade inválido.', 400);
  }
  return cleaned as ActivityStatus;
}

function cleanOwner(owner: string | null | undefined): string {
  return cleanActivityListFilter(owner ?? undefined) ?? '';
}

function cleanTime(time: string | null | undefined): string | null {
  return cleanActivityListFilter(time ?? undefined) || null;
}

function cleanObservations(observations: string | null | undefined): string | null {
  if (observations == null) return null;
  const cleaned = observations.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim();
  return cleaned === '' ? null : cleaned;
}

export class PrismaActivityRepository implements ActivityRepository {
  async findAllPaginated(
    rawOrganizationId: string,
    dateStr?: string,
    page = 1,
    limit = 50,
    filters: ActivityListFilters = {},
  ): Promise<ActivityPage> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const where: Prisma.ActivityWhereInput = { organizationId, deletedAt: null };
    // Data do recorte vinda de cópia: fullwidth/invisível limpa antes
    // do dia civil; só-invisível é 400, não recorte ignorado
    // (FIX-AGENDA-36).
    const cleanedDate = cleanActivityListFilter(dateStr);
    if (dateStr && !cleanedDate) throw new AppError('Data inválida.', 400);
    if (cleanedDate) {
      const dateStr = cleanedDate;
      // `?date=YYYY-MM-DD` é dia civil no fuso do produto — o setHours anterior usava o fuso do
      // SERVIDOR (UTC em produção), janela desalinhada do dia que o usuário enxerga.
      const civilRange = civilDayRangeUtc(dateStr);
      if (civilRange) {
        where.date = civilRange;
      } else {
        const searchDate = new Date(dateStr);
        if (Number.isNaN(searchDate.getTime())) throw new AppError('Data inválida.', 400);
        // Instante -> dia civil em São Paulo (setHours usava o fuso do servidor).
        where.date = civilDayRangeUtc(civilDateInZone(searchDate)) ?? undefined;
      }
    }
    applyListFilters(where, filters);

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
      data: activities.map(serializeActivity) as unknown as Activity[],
      meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) },
    };
  }

  async findRange(
    rawOrganizationId: string,
    from: Date,
    to: Date,
    filters: ActivityListFilters = {},
  ): Promise<Activity[]> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const where: Prisma.ActivityWhereInput = {
      organizationId,
      deletedAt: null,
      date: { gte: from, lt: to },
    };
    applyListFilters(where, filters);
    const activities = await prisma.activity.findMany({
      where,
      include: { lead: { include: { company: true, contact: true } } },
      orderBy: ACTIVITY_ORDER_BY,
      // Teto de linhas: janela de 92 dias sem take materializava o tenant inteiro.
      take: 2000,
    });
    return activities.map(serializeActivity) as unknown as Activity[];
  }

  async findById(rawOrganizationId: string, rawId: string): Promise<Activity | null> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const id = cleanActivityId(rawId);
    const activity = await prisma.activity.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    return activity ? (serializeActivity(activity) as unknown as Activity) : null;
  }

  async findAllWithFilters(rawOrganizationId: string, dateStr?: string): Promise<Activity[]> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const where: Prisma.ActivityWhereInput = { organizationId, deletedAt: null };
    // Data do recorte vinda de cópia: fullwidth/invisível limpa antes
    // do dia civil; só-invisível é 400, não recorte ignorado
    // (FIX-AGENDA-36).
    const cleanedDate = cleanActivityListFilter(dateStr);
    if (dateStr && !cleanedDate) throw new AppError('Data inválida.', 400);
    if (cleanedDate) {
      const dateStr = cleanedDate;
      const civilRange = civilDayRangeUtc(dateStr);
      if (civilRange) {
        where.date = civilRange;
      } else {
        const searchDate = new Date(dateStr);
        if (Number.isNaN(searchDate.getTime())) throw new AppError('Data inválida.', 400);
        where.date = civilDayRangeUtc(civilDateInZone(searchDate)) ?? undefined;
      }
    }
    const activities = await prisma.activity.findMany({
      where,
      include: { lead: { include: { company: true, contact: true } } },
      orderBy: ACTIVITY_ORDER_BY,
    });
    return activities.map(serializeActivity) as unknown as Activity[];
  }

  async createWithTimeline(
    rawOrganizationId: string,
    data: Partial<Activity> & {
      type: ActivityType;
      status: ActivityStatus;
      leadId: string;
      date: string | Date;
    },
  ): Promise<Activity> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const leadId = cleanLeadId(data.leadId);
    const type = cleanActivityType(data.type);
    const status = cleanActivityStatusLabel(data.status);
    // leadId nunca era validado contra organizationId — Activity cross-tenant derrubava o
    // $transaction no TimelineEvent (policy de tenant) ou ficava órfã. Ver leadOwnership.ts.
    await assertActivityLeadInTenant(organizationId, leadId);
    const activityDate = parseActivityDate(data.date);
    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [activity] = await prisma.$transaction([
      prisma.activity.create({
        // Allowlist explícita: spread de `data` deixava chamador interno injetar
        // organizationId/deletedAt/id fora do contrato.
        data: {
          type: toPrismaActivityType(type) as unknown as Prisma.ActivityCreateInput['type'],
          ...data,
          // FIX-LEADS-TENANT-3: id/soft-delete nunca vêm do payload.
          id: undefined,
          deletedAt: undefined,
          deletedBy: undefined,
          deleteReason: undefined,
          type: toPrismaActivityType(data.type) as unknown as Prisma.ActivityCreateInput['type'],
          status: toPrismaActivityStatus(
            status,
          ) as unknown as Prisma.ActivityCreateInput['status'],
          owner: cleanOwner(data.owner),
          time: cleanTime(data.time),
          observations: cleanObservations(data.observations),
          leadId,
          organizationId,
          date: activityDate,
        } as unknown as Prisma.ActivityCreateInput,
      }),
      prisma.timelineEvent.create({
        data: {
          type: 'activity',
          description: `Atividade '${type}' agendada para ${activityDate.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
          leadId,
        },
      }),
    ]);

    return serializeActivity(activity) as unknown as Activity;
  }

  async updateWithTimeline(
    rawOrganizationId: string,
    rawId: string,
    data: Partial<Activity> & {
      type?: ActivityType;
      status?: ActivityStatus;
      date?: string | Date;
    },
  ): Promise<Activity> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const id = cleanActivityId(rawId);
    const leadId = data.leadId !== undefined ? cleanLeadId(data.leadId) : undefined;
    const type = data.type !== undefined ? cleanActivityType(data.type) : undefined;
    const status = data.status !== undefined ? cleanActivityStatusLabel(data.status) : undefined;
    // deletedAt no pre-check: sem isso um PUT podia "ressuscitar"/editar atividade
    // soft-deletada (o update por `id` não filtrava exclusão).
    const currentActivity = await prisma.activity.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!currentActivity) throw new AppError('Activity not found', 404);
    // PUT aceita leadId via activitySchema.partial() — mesma validação de tenant do create.
    if (leadId) await assertActivityLeadInTenant(organizationId, leadId);

    const updateData: Prisma.ActivityUpdateInput = {};
    if (data.owner !== undefined) updateData.owner = cleanOwner(data.owner);
    if (data.time !== undefined) updateData.time = cleanTime(data.time);
    if (data.observations !== undefined)
      updateData.observations = cleanObservations(data.observations);
    if (leadId !== undefined) updateData.leadId = leadId;
    // Tenant/id nunca vêm do payload; escrita amarrada ao tenant e a não-deletado.
    const {
      id: _ignoredId,
      organizationId: _ignoredOrg,
      ...safeData
    } = data as Record<string, unknown>;
    const updateData: Prisma.ActivityUpdateInput = { ...safeData } as Prisma.ActivityUpdateInput;
    if (data.date) updateData.date = parseActivityDate(data.date);
    if (type)
      updateData.type = toPrismaActivityType(
        type,
      ) as unknown as Prisma.ActivityUpdateInput['type'];
    if (status)
      updateData.status = toPrismaActivityStatus(
        status,
      ) as unknown as Prisma.ActivityUpdateInput['status'];

    // Escrita escopada por tenant+soft-delete (não só o pré-check): updateMany com
    // count fecha a janela TOCTOU entre checar e gravar.
    const { count } = await prisma.activity.updateMany({
    const activity = await prisma.activity.update({
      where: { id, organizationId, deletedAt: null },
      data: updateData,
    // FIX-LEADS-TENANT-3: escrita autocontida no tenant + sem mass assignment de
    // id/organizationId/soft-delete (antes where só {id} e spread livre).
      where: { id, organizationId },
      data: {
        ...updateData,
        id: undefined,
        organizationId: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deleteReason: undefined,
      },
    });
    if (count === 0) throw new AppError('Activity not found', 404);
    const activity = await prisma.activity.findFirstOrThrow({
      where: { id, organizationId },
    });
    if (count === 0) throw new AppError('Activity not found', 404);
    const activity = await prisma.activity.findFirstOrThrow({
      where: { id, organizationId },
    });

    if (status && updateData.status !== currentActivity.status) {
      await prisma.timelineEvent.create({
        data: {
          type: 'activity',
          description: `Status da atividade '${fromPrismaActivityType(currentActivity.type)}' alterado para '${status}'`,
          leadId: cleanActivityListFilter(currentActivity.leadId) ?? currentActivity.leadId,
        },
      });
    }
    return serializeActivity(activity) as unknown as Activity;
  }

  async delete(rawOrganizationId: string, rawId: string): Promise<Activity> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const id = cleanActivityId(rawId);
    const existing = await prisma.activity.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!existing) throw new AppError('Activity not found', 404);

    const { count } = await prisma.activity.updateMany({
    const deleted = await prisma.activity.update({
      where: { id, organizationId, deletedAt: null },
      where: { id, organizationId },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw new AppError('Activity not found', 404);
    const deleted = await prisma.activity.findFirstOrThrow({
      where: { id, organizationId },
    });
    return serializeActivity(deleted) as unknown as Activity;
  }
}

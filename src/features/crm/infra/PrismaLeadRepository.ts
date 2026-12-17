import {
  CrmPipelineEntity,
  type LeadFunnel,
  type Prisma,
  type LeadStatus as PrismaLeadStatus,
} from '@prisma/client';
import {
  fromPrismaActivityStatus,
  fromPrismaActivityType,
  fromPrismaCompanyStatus,
  fromPrismaLeadStatus,
  isLeadClosingStatus,
  toPrismaLeadStatus,
} from '../../../lib/enumMap.js';
import { prisma } from '../../../lib/prisma.js';
import { searchLeadIds } from '../../../lib/search/index.js';
import type { LeadStatus } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { recordLeadFieldChanges } from '../../../shared/services/leadFieldChangeHistory.service.js';
import { recordStageTransition } from '../../../shared/services/leadStageHistory.service.js';
import type { Lead, LeadRepository } from '../domain/Lead.js';

/**
 * CRM-011 (`docs/audits/repository-debt-audit/agents/CRM.md`): `Lead.status` (o enum `LeadStatus`
 * fixo, mapeado 1:1 pro Kanban legado em `CrmBoard.tsx`) e `Lead.pipelineStageId` (a etapa de um
 * `CrmPipeline` configurável por organização, usada por CRM360 e pelos relatórios de
 * `commercial-intelligence`) são DUAS representações independentemente armazenadas do mesmo
 * conceito de "etapa atual do negócio". `PrismaCrm360Repository.updateLeadStage` já escreve as
 * duas juntas quando o movimento vem do board de pipeline; esta função fecha o mesmo caminho para
 * quem muda só `status` (Kanban de Leads legado, agentes de IA via `LeadUseCases.updateLeadStatus`,
 * edição completa via `PUT /api/leads/:id`) — sem isso, `pipelineStageId` ficava congelado na
 * etapa antiga enquanto `status` avançava, divergindo do que os relatórios de pipeline leem.
 * Prioriza uma etapa dentro do pipeline atual do lead (preserva pipelines customizados/reordenados
 * pela organização); cai para o pipeline padrão da organização quando não encontra uma etapa lá
 * (ex.: lead legado ainda sem `pipelineId`).
 */
async function findMatchingPipelineStage(
  organizationId: string,
  status: PrismaLeadStatus | undefined,
  preferredPipelineId?: string | null,
  funnel?: LeadFunnel | null,
) {
  if (!status) return null;

  // FIX-PIPELINES-DEALS-3 (estágios/tenant): a etapa sincronizada precisa ser de pipeline
  // ATIVO e da MESMA entidade do funil do registro. Sem isso, o caminho legado de `status`
  // podia gravar pipelineStageId de pipeline inativo (invisível no board) ou de outro funil
  // (Lead com etapa de Negócio e vice-versa), divergindo de updateLeadStage, que rejeita
  // transição cross-funnel. Sem etapa compatível, retorna null e só `status` é gravado —
  // comportamento já existente para status sem mapeamento.
  const entity =
    funnel === 'Lead'
      ? CrmPipelineEntity.Lead
      : funnel === 'Negocio'
        ? CrmPipelineEntity.Negocio
        : undefined;

  if (preferredPipelineId) {
    const inCurrentPipeline = await prisma.crmPipelineStage.findFirst({
      where: {
        leadStatus: status,
        pipelineId: preferredPipelineId,
        pipeline: { organizationId, active: true, ...(entity ? { entity } : {}) },
      },
    });
    if (inCurrentPipeline) return inCurrentPipeline;
  }

  return prisma.crmPipelineStage.findFirst({
    where: {
      leadStatus: status,
      pipeline: { organizationId, active: true, isDefault: true, ...(entity ? { entity } : {}) },
    },
  });
}

/** P2025 numa escrita com guarda otimista = estado mudou entre leitura e escrita. */
function isPrismaRecordNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2025'
  );
}

/**
 * Tenancy defense-in-depth (handoff 01A→04, onda-paralela-8): `companyId`/`contactId`/
 * `pipelineId`/`pipelineStageId` chegam do body do cliente via `leadSchema` e eram gravados por
 * spread sem verificar se pertencem ao `organizationId` do requisitante. A RLS mitiga a leitura,
 * mas o vínculo cross-tenant persistia (e vazava PII se a RLS estivesse inativa). Cada FK
 * referenciada é validada com `findFirst` escopado por tenant antes de qualquer escrita — id
 * estrangeiro vira 404, sem escrita órfã. Campos nulos/ausentes (limpeza de vínculo) não são
 * validados: não há o que conferir.
 */
async function assertLeadRelationsInTenant(
  organizationId: string,
  data: {
    companyId?: string | null;
    contactId?: string | null;
    pipelineId?: string | null;
    pipelineStageId?: string | null;
  },
): Promise<void> {
  if (data.companyId) {
    const found = await prisma.company.findFirst({
      where: { id: data.companyId, organizationId },
      select: { id: true },
    });
    if (!found) throw new AppError('Empresa vinculada não encontrada.', 400);
  }
  if (data.contactId) {
    const found = await prisma.contact.findFirst({
      where: { id: data.contactId, organizationId },
      select: { id: true },
    });
    if (!found) throw new AppError('Contato vinculado não encontrado.', 400);
  }
  if (data.pipelineId) {
    const found = await prisma.crmPipeline.findFirst({
      where: { id: data.pipelineId, organizationId },
      select: { id: true },
    });
    if (!found) throw new AppError('Pipeline vinculado não encontrado.', 400);
  }
  if (data.pipelineStageId) {
    const found = await prisma.crmPipelineStage.findFirst({
      where: { id: data.pipelineStageId, pipeline: { organizationId } },
      select: { id: true, pipelineId: true },
    });
    if (!found) throw new AppError('Etapa de pipeline vinculada não encontrada.', 400);
    // Etapa de outro pipeline que o informado: mesma resposta de "não encontrada" (sem distinguir).
    if (data.pipelineId && found.pipelineId !== data.pipelineId) {
      throw new AppError('Etapa de pipeline vinculada não encontrada.', 400);
    }
  }
}

function serializeLead<
  T extends {
    status: string;
    company?: { status: string } | null;
    activities?: Array<{ type: string; status: string }>;
  },
>(lead: T, forecastProbabilityAi: number | null = null): unknown {
  return {
    ...lead,
    status: fromPrismaLeadStatus(lead.status),
    forecastProbabilityAi,
    ...(lead.company
      ? { company: { ...lead.company, status: fromPrismaCompanyStatus(lead.company.status) } }
      : {}),
    ...(lead.activities
      ? {
          activities: lead.activities.map((a) => ({
            ...a,
            type: fromPrismaActivityType(a.type),
            status: fromPrismaActivityStatus(a.status),
          })),
        }
      : {}),
  };
}

/** Junta o `forecastProbabilityAi` mais recente (CopilotoDealHealthSnapshot, append-only) para um
 * lote de leads numa única query — nunca N+1, e nunca fabrica valor para quem não tem snapshot
 * (fica `null`, tratado como "Não disponível" pela UI, nunca 0). */
async function loadLatestForecastProbabilityAi(
  organizationId: string,
  leadIds: string[],
): Promise<Map<string, number | null>> {
  if (leadIds.length === 0) return new Map();
  const snapshots = await prisma.copilotoDealHealthSnapshot.findMany({
    where: { organizationId, leadId: { in: leadIds } },
    orderBy: { createdAt: 'desc' },
    distinct: ['leadId'],
    select: { leadId: true, forecastProbabilityAi: true },
  });
  return new Map(snapshots.map((snapshot) => [snapshot.leadId, snapshot.forecastProbabilityAi]));
}

/**
 * `expectedCloseAt` chega como string (ISO/data simples), "" (campo limpo no formulário) ou null.
 * "" ia direto ao Prisma como DateTime inválido (500); agora vira `null` (limpa a data) e data
 * inparseável vira 400.
 */
function normalizeExpectedCloseAt(
  value: Partial<Lead>['expectedCloseAt'],
): Date | null | undefined {
  if (value === undefined || value === null || (value as unknown) === '') {
    return value === undefined ? undefined : null;
  }
  const parsed = new Date(value as unknown as string | Date);
  if (Number.isNaN(parsed.getTime()))
    throw new AppError('Data de fechamento prevista inválida.', 400);
  return parsed;
}

export class PrismaLeadRepository implements LeadRepository {
  async findAllWithFilters(
    organizationId: string,
    status?: string,
    page: number = 1,
    limit: number = 50,
    funnel?: LeadFunnel,
    query?: string,
  ): Promise<{ data: Lead[]; meta: unknown }> {
    const where: Prisma.LeadWhereInput = { organizationId };
    if (status) {
      where.status = toPrismaLeadStatus(
        status as LeadStatus,
      ) as unknown as Prisma.LeadWhereInput['status'];
    }
    if (funnel) where.funnel = funnel;

    if (query) {
      const matchedIds = await searchLeadIds(organizationId, query, 500);
      if (matchedIds !== null) {
        if (matchedIds.length === 0) {
          return { data: [], meta: { total: 0, page, limit, totalPages: 0 } };
        }
        where.id = { in: matchedIds };
      } else {
        // Fallback to postgres basic search
        where.OR = [
          { title: { contains: query, mode: 'insensitive' } },
          { contact: { name: { contains: query, mode: 'insensitive' } } },
          { company: { legalName: { contains: query, mode: 'insensitive' } } },
        ];
      }
    }

    const skip = (page - 1) * limit;

    // Priorização por probabilidade de fechamento (item 4 de "IA Agêntica de Vendas"), não por
    // última atividade: `probability` é a probabilidade OFICIAL do CRM (atualizada a cada troca
    // de estágio via LeadStageHistory), leads sem probabilidade ainda calculada vão para o fim
    // (nulls: 'last'), não para o topo — o default do Postgres em DESC é nulls FIRST, que
    // colocaria leads não qualificados acima de oportunidades reais. `lastInteraction` e
    // `createdAt` continuam como desempate, não como critério principal.
    const leads = await prisma.lead.findMany({
      where,
      skip,
      take: limit,
      include: { company: true, contact: true },
      orderBy: [
        { probability: { sort: 'desc', nulls: 'last' } },
        { lastInteraction: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
    });
    const total = await prisma.lead.count({ where });

    const forecastByLeadId = await loadLatestForecastProbabilityAi(
      organizationId,
      leads.map((lead) => lead.id),
    );

    return {
      data: leads.map((lead) =>
        serializeLead(lead, forecastByLeadId.get(lead.id) ?? null),
      ) as unknown as Lead[],
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(organizationId: string, id: string): Promise<Lead | null> {
    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      include: {
        company: true,
        contact: true,
        activities: { orderBy: { date: 'desc' } },
        timeline: { orderBy: { createdAt: 'desc' } },
        internalNotes: { orderBy: { createdAt: 'desc' } },
      },
    });
    return lead ? (serializeLead(lead) as unknown as Lead) : null;
  }

  async create(organizationId: string, data: Partial<Lead> & { status: string }): Promise<Lead> {
    await assertLeadRelationsInTenant(organizationId, data);
    const expectedCloseAt = normalizeExpectedCloseAt(data.expectedCloseAt);
    const lead = await prisma.lead.create({
      data: {
        ...data,
        expectedCloseAt,
        status: toPrismaLeadStatus(
          data.status as LeadStatus,
        ) as unknown as Prisma.LeadCreateInput['status'],
        organizationId,
        company: undefined,
        contact: undefined,
        activities: undefined,
        internalNotes: undefined,
        timeline: {
          create: {
            type: 'creation',
            description: 'Lead criado no sistema',
          },
        },
      } as Prisma.LeadUncheckedCreateInput,
      include: { company: true, contact: true },
    });
    return serializeLead(lead) as unknown as Lead;
  }

  async update(
    organizationId: string,
    id: string,
    // `status` aqui é o rótulo legível (ex.: "Proposta Enviada", tipo `LeadStatus` de
    // `lib/zod`), não o enum do Prisma (`Lead['status']`, ex.: "Proposta_Enviada") — por isso o
    // `Omit`: sem ele, a interseção com `Partial<Lead>` reduziria o tipo de `status` para só os
    // identificadores do Prisma, o que nunca refletiu o valor real que este método recebe (ver
    // `toPrismaLeadStatus` logo abaixo, que já assumia o rótulo).
    data: Omit<Partial<Lead>, 'status'> & { status?: string },
  ): Promise<Lead> {
    // FKs referenciadas pelo cliente validadas contra o tenant antes de qualquer escrita
    // (handoff 01A→04) — ver assertLeadRelationsInTenant no topo do arquivo.
    await assertLeadRelationsInTenant(organizationId, data);
    // Não fazemos findFirst prévio: se o lead não existir (ou não pertencer ao org),
    // o Prisma lança P2025 que o errorHandler mapeia para 404 — sem N+1 queries.
    // O `where` inclui organizationId para garantir isolamento de tenant.
    // Mesmo cast de conveniência da linha de baixo (toPrismaLeadStatus(data.status as LeadStatus)):
    // o tipo de domínio de Lead.status não bate 1:1 com o LeadStatus "rótulo legível" do zod.
    const statusLabel = data.status as LeadStatus | undefined;
    const isClosingNow = isLeadClosingStatus(statusLabel);
    const expectedCloseAt = normalizeExpectedCloseAt(data.expectedCloseAt);
    const prismaStatus = data.status
      ? (toPrismaLeadStatus(
          data.status as LeadStatus,
        ) as unknown as Prisma.LeadUpdateInput['status'])
      : undefined;
    // CRM-011: só sincroniza pipelineId/pipelineStageId a partir de `status` quando o próprio
    // payload não está gerenciando o pipeline explicitamente (ver findMatchingPipelineStage acima)
    // — evita pisar num pipelineStageId que o caller já decidiu de propósito nesta mesma chamada.
    const syncsPipelineToStatus =
      data.status !== undefined &&
      data.pipelineId === undefined &&
      data.pipelineStageId === undefined;
    // CLOSEDATE Intelligence / Handoffs: só quando o payload toca um campo rastreado, lê o valor
    // anterior (uma query leve) para registrar a mudança real em LeadFieldChange. Reaproveitada
    // também pelo CRM-011 acima, quando precisamos saber o pipelineId/pipelineStageId atuais do
    // lead antes de decidir a nova etapa correspondente ao novo status.
    // Sem isso, nenhum adiamento de data prevista nem troca de responsável feito por esta rota
    // (PUT /api/leads/:id, único caminho da UI para os dois campos) deixaria histórico.
    const tracksField = data.expectedCloseAt !== undefined || data.owner !== undefined;
    const previousLead =
      tracksField || syncsPipelineToStatus || data.status !== undefined
        ? await prisma.lead.findFirst({
            where: { id, organizationId, deletedAt: null },
            select: {
              expectedCloseAt: true,
              owner: true,
              pipelineId: true,
              pipelineStageId: true,
              status: true,
              closedAt: true,
              funnel: true,
            },
          })
        : null;
    const previousTracked = tracksField ? previousLead : null;
    const matchedStage = syncsPipelineToStatus
      ? await findMatchingPipelineStage(
          organizationId,
          prismaStatus as unknown as PrismaLeadStatus | undefined,
          previousLead?.pipelineId,
          previousLead?.funnel,
        )
      : null;
    let lead: Prisma.LeadGetPayload<Record<string, never>>;
    try {
      lead = await prisma.lead.update({
        // deletedAt: null — registro soft-deleted não é editável/movível por esta rota.
        // Com sincronia de etapa, guarda otimista na etapa anterior (concorrência).
        where: {
          id,
          organizationId,
          deletedAt: null,
          ...(syncsPipelineToStatus && previousLead
            ? { pipelineStageId: previousLead.pipelineStageId }
            : {}),
        },
        data: {
          ...data,
          expectedCloseAt,
          ...(data.status ? { status: prismaStatus } : {}),
          // Mesma lógica de closedAt de updateStatus (ver comentário lá) — este método também
          // aceita `status` no payload, então precisa manter a mesma garantia.
          // closedAt preservado se já estava fechado: re-gravar status fechado não pode
          // deslocar o mês do ganho/perdido nos relatórios (ver updateStatus).
          ...(data.status
            ? { closedAt: isClosingNow ? (previousLead?.closedAt ?? new Date()) : null }
            : {}),
          // CRM-011 (docs/audits/repository-debt-audit/agents/CRM.md): mantém pipelineId/
          // pipelineStageId/probability (a etapa de CrmPipeline) em sincronia com `status` (o
          // LeadStatus fixo) quando a mudança de etapa chega por esta rota em vez de
          // `/api/crm/records/:id/stage` — ver findMatchingPipelineStage no topo do arquivo.
          ...(matchedStage
            ? {
                pipelineId: matchedStage.pipelineId,
                pipelineStageId: matchedStage.id,
                probability: matchedStage.probability,
              }
            : {}),
          organizationId: undefined,
          company: undefined,
          contact: undefined,
          activities: undefined,
          internalNotes: undefined,
          timeline: {
            create: {
              type: 'edition',
              description: 'Dados do lead atualizados',
            },
          },
        } as Prisma.LeadUpdateInput,
      });
    } catch (error) {
      if (syncsPipelineToStatus && previousLead && isPrismaRecordNotFound(error)) {
        throw new AppError(
          'Conflito de concorrência: o registro mudou de etapa durante a atualização. Recarregue e tente novamente.',
          409,
        );
      }
      throw error;
    }
    if (previousTracked) {
      await recordLeadFieldChanges(
        organizationId,
        id,
        previousTracked,
        { expectedCloseAt: expectedCloseAt as Date | null | undefined, owner: data.owner },
        { source: 'crm' },
      );
    }
    if (matchedStage && previousLead && previousLead.pipelineStageId !== matchedStage.id) {
      await recordStageTransition(
        organizationId,
        id,
        {
          id: matchedStage.id,
          name: matchedStage.name,
          probability: matchedStage.probability,
          isWon: matchedStage.isWon,
          isLost: matchedStage.isLost,
        },
        matchedStage.pipelineId,
      );
    }
    return serializeLead(lead) as unknown as Lead;
  }

  async updateStatus(
    organizationId: string,
    id: string,
    newStatus: string,
    // Campos de formulário (owner/tags) opcionais: quando o caller já tem outros campos para
    // gravar junto da mudança de etapa (ex.: batchUpdateLeads), eles entram na MESMA
    // prisma.lead.update — duas escritas separadas abriria janela de gravação parcial.
    extraFields?: { owner?: string | null; tags?: string[] },
  ): Promise<Lead> {
    // Busca o status atual para compor a mensagem de timeline, e valida a existência + tenant
    // numa única query. Se não encontrar, lança Error que o errorHandler converte em 404.
    const currentLead = await prisma.lead.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!currentLead) throw new AppError('Lead not found', 404);

    const previousStatusLabel = fromPrismaLeadStatus(currentLead.status);
    // closedAt: setado só nesta transição (não é @updatedAt) — analytics.service.ts depende
    // disso pra "ganho/perdido no mês" não contar como fechamento qualquer update posterior do
    // lead (sync do Bitrix, uma ligação tocando só lastInteraction, etc.). Volta a null se o
    // lead for reaberto pra uma etapa que não é final.
    // Os dois estágios "...Cancelado" dos pilotos comerciais entram aqui pelo mesmo motivo que
    // "Negócios Perdidos": crm360.service.ts (DEAL_STAGES) já os define como isLost:true — sem
    // fechar closedAt aqui, um piloto cancelado por este caminho (update legado de status, sem
    // passar por /api/crm/records/:id/stage) ficaria "aberto" para sempre nos relatórios.
    // Lista compartilhada com update() (acima) e PrismaCrm360Repository.updateLeadStage() —
    // ver isLeadClosingStatus em src/lib/enumMap.ts.
    const isClosingNow = isLeadClosingStatus(newStatus);
    const prismaStatus = toPrismaLeadStatus(
      newStatus as LeadStatus,
    ) as unknown as Prisma.LeadUpdateInput['status'];
    // CRM-011 (docs/audits/repository-debt-audit/agents/CRM.md): este é o caminho que o Kanban de
    // Leads legado (CrmBoard.tsx, via PUT /api/leads/:id {status}) e os agentes de IA
    // (LeadUseCases.updateLeadStatus) usam para mover a etapa de um lead. Antes desta correção,
    // ele só tocava `status`, deixando `pipelineId`/`pipelineStageId` (a etapa "real" do
    // CrmPipeline, lida por CRM360 e pelos relatórios de commercial-intelligence) congelados na
    // etapa anterior — as duas representações do "estágio atual" divergiam silenciosamente assim
    // que alguém usasse este caminho em vez de `/api/crm/records/:id/stage`
    // (PrismaCrm360Repository.updateLeadStage, que já fazia essa sincronia). Resolve buscando a
    // CrmPipelineStage cujo `leadStatus` corresponde ao novo status (preferindo o pipeline atual
    // do lead) e gravando as duas junto, mais o registro em LeadStageHistory.
    const matchedStage = await findMatchingPipelineStage(
      organizationId,
      prismaStatus as unknown as PrismaLeadStatus | undefined,
      currentLead.pipelineId,
      currentLead.funnel,
    );
    let lead: Prisma.LeadGetPayload<{
      include: {
        company: true;
        contact: true;
        timeline: { orderBy: { createdAt: 'desc' }; take: 1 };
      };
    }>;
    try {
      lead = await prisma.lead.update({
        // Tenant + soft-delete + guarda otimista no status anterior: movimentação
        // concorrente do mesmo registro vira 409, não last-write-wins com histórico duplo.
        where: { id, organizationId, deletedAt: null, status: currentLead.status },
        data: {
          status: prismaStatus,
          // Já fechado e continua fechado: preserva o closedAt original (mês do ganho/perdido).
          closedAt: isClosingNow ? (currentLead.closedAt ?? new Date()) : null,
          ...(matchedStage
            ? {
                pipelineId: matchedStage.pipelineId,
                pipelineStageId: matchedStage.id,
                probability: matchedStage.probability,
              }
            : {}),
          ...(extraFields?.owner !== undefined ? { owner: extraFields.owner } : {}),
          ...(extraFields?.tags !== undefined ? { tags: extraFields.tags } : {}),
          timeline: {
            create: {
              type: 'movement',
              description: `Lead movido de '${previousStatusLabel}' para '${newStatus}'`,
            },
          },
        },
        include: {
          company: true,
          contact: true,
          timeline: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
    } catch (error) {
      if (isPrismaRecordNotFound(error)) {
        throw new AppError(
          'Conflito de concorrência: o registro mudou de etapa durante a movimentação. Recarregue e tente novamente.',
          409,
        );
      }
      throw error;
    }
    if (matchedStage && currentLead.pipelineStageId !== matchedStage.id) {
      await recordStageTransition(
        organizationId,
        id,
        {
          id: matchedStage.id,
          name: matchedStage.name,
          probability: matchedStage.probability,
          isWon: matchedStage.isWon,
          isLost: matchedStage.isLost,
        },
        matchedStage.pipelineId,
      );
    }
    return serializeLead(lead) as unknown as Lead;
  }

  async delete(organizationId: string, id: string): Promise<Lead> {
    // CORREÇÃO: Usar soft delete (update com deletedAt) em vez de hard delete.
    // A chamada direta a prisma.lead.delete() bypassava a extensão em prisma.ts que
    // intercepta deletes e os converte para update com deletedAt — o registro era
    // removido fisicamente do banco. Agora aplicamos o soft delete explicitamente,
    // garantindo consistência com o resto do sistema (filtros de findMany, cascade, etc.).
    // O `where` inclui organizationId para garantir isolamento de tenant.
    const lead = await prisma.lead
      .update({
        where: { id, organizationId },
        data: { deletedAt: new Date() },
      })
      .catch((err) => {
        // Prisma lança P2025 quando o registro não existe (ou está isolado por RLS/organizationId)
        // — propagamos como AppError(404) para o errorHandler responder 404 explícito.
        if (err?.code === 'P2025') throw new AppError('Lead not found', 404);
        throw err;
      });
    return lead as unknown as Lead;
  }

  async findAllForExport(organizationId: string): Promise<Lead[]> {
    const leads = await prisma.lead.findMany({
      where: { organizationId },
      include: { company: true, contact: true },
      orderBy: { createdAt: 'desc' },
    });
    // CORREÇÃO: Aplicar serializeLead para converter enums internos do Prisma
    // (ex: 'Lead_Recebido') para os rótulos legíveis usados na UI e no CSV
    // (ex: 'Lead Recebido'). Sem isso, o Bitrix24 recebia valores ilegíveis.
    return leads.map(serializeLead) as unknown as Lead[];
  }
}

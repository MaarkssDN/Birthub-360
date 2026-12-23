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
import { cleanCopyIdentifier, LEAD_STATUS, type LeadStatus } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { recordLeadFieldChanges } from '../../../shared/services/leadFieldChangeHistory.service.js';
import { recordStageTransition } from '../../../shared/services/leadStageHistory.service.js';
import type { Lead, LeadRepository } from '../domain/Lead.js';

/**
 * FIX-LEADS-47: a fronteira do adaptador Prisma seguia crua para chamador
 * direto (IA/interno/importação, sem passar pelo LeadUseCases) — tenant/id/
 * status/funnel/refs/owner/tags em largura total ou com zero-width
 * consultavam/gravavam fantasma e só-invisível passava como presente.
 * Variante casa a forma limpa; tenant/id/status só-invisível ou inválido é
 * 400 sem consultar; ref/owner só-invisível limpa o vínculo/dono; tags
 * deduplicam na forma limpa.
 */
function cleanOrganizationId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('organizationId deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanLeadId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('id do lead deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanStatusLabel(value: unknown): LeadStatus {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('status deve ser um status de lead válido.', 400);
  }
  const cleaned = cleanCopyIdentifier(value);
  if ((LEAD_STATUS as readonly string[]).includes(cleaned)) return cleaned as LeadStatus;
  const label = fromPrismaLeadStatus(cleaned);
  if ((LEAD_STATUS as readonly string[]).includes(label)) return label;
  throw new AppError('status deve ser um status de lead válido.', 400);
}

function cleanRef<T extends string | null | undefined>(value: T): T {
  if (value === undefined || value === null) return value;
  const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
  return (cleaned === '' ? null : cleaned) as T;
}

function cleanTags(value: string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return [...new Set(value.map((tag) => cleanCopyIdentifier(tag)).filter((tag) => tag !== ''))];
}

function cleanLeadWriteData<T extends Record<string, unknown>>(data: T): T {
  return {
    ...data,
    ...('companyId' in data ? { companyId: cleanRef(data.companyId as string | null) } : {}),
    ...('contactId' in data ? { contactId: cleanRef(data.contactId as string | null) } : {}),
    ...('pipelineId' in data ? { pipelineId: cleanRef(data.pipelineId as string | null) } : {}),
    ...('pipelineStageId' in data
      ? { pipelineStageId: cleanRef(data.pipelineStageId as string | null) }
      : {}),
    ...('owner' in data ? { owner: cleanRef(data.owner as string | null) } : {}),
    ...('tags' in data ? { tags: cleanTags(data.tags as string[] | undefined) } : {}),
  };
}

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
  // FIX-PIPELINES-18: pipeline soft-deleted (deletedAt) também não é destino válido —
  // updateLeadStage/board já exigem `active: true, deletedAt: null`, mas este caminho só
  // exigia `active`, então a sincronia podia apontar para pipeline excluído (invisível no
  // board). E `findFirst` sem `orderBy` com duas etapas do mesmo `leadStatus` no pipeline
  // (customizada + padrão) escolhia em ordem indefinida do Postgres — pipelineStageId,
  // probability e histórico podiam sair da etapa errada e variar entre execuções. A ordem
  // determinística é a mesma do board (sortOrder, id).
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
        pipeline: { organizationId, active: true, deletedAt: null, ...(entity ? { entity } : {}) },
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    if (inCurrentPipeline) return inCurrentPipeline;
  }

  return prisma.crmPipelineStage.findFirst({
    where: {
      leadStatus: status,
      pipeline: {
        organizationId,
        active: true,
        deletedAt: null,
        isDefault: true,
        ...(entity ? { entity } : {}),
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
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
  funnel?: LeadFunnel | null,
): Promise<{
  stagePipelineId?: string;
  stageIsClosing?: boolean;
  stageProbability?: number;
  explicitStage?: {
    id: string;
    name: string;
    probability: number;
    isWon: boolean;
    isLost: boolean;
    leadStatus: PrismaLeadStatus | null;
  };
}> {
  if (data.companyId) {
    const found = await prisma.company.findFirst({
      where: { id: data.companyId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!found) throw new AppError('Empresa vinculada não encontrada.', 400);
  }
  if (data.contactId) {
    const found = await prisma.contact.findFirst({
      where: { id: data.contactId, organizationId, deletedAt: null },
      select: { id: true, companyId: true },
    });
    if (!found) throw new AppError('Contato vinculado não encontrado.', 400);
    // FIX-LEADS-TENANT-20261215: mesmo tenant não basta — sem FK composta no banco
    // (plano Samuel/Pietro/Vera), a aplicação impede lead apontando para contato de
    // outra empresa que não a companyId do próprio lead.
    if (data.companyId && found.companyId !== data.companyId) {
      throw new AppError('Contato vinculado não pertence à empresa vinculada.', 400);
    }
  }
  // FIX-PIPELINES-19: pipeline explícito também precisa estar utilizável — a checagem
  // era só de tenant, então create/update aceitavam pipeline inativo/soft-deleted (e
  // etapa dele), invisível no board e rejeitado por updateLeadStage/board/sincronia
  // legada (FIX-PIPELINES-18). O registro nascia/atualizava apontando para um funil
  // que nenhuma leitura de pipeline exibe. Mesma regra nos dois refs explícitos.
  // FIX-PIPELINES-20: utilizável também é ser do funil do registro — create/update
  // aceitavam pipeline/etapa da outra entidade (Lead em funil de Negócios e
  // vice-versa, inclusive SmartProcess), cross-funnel que updateLeadStage/board/
  // sincronia legada rejeitam: o registro sumia do board do próprio funil e
  // contornava convertLead. Entidade incompatível = mesma resposta "não encontrado".
  const expectedEntity =
    funnel === 'Lead'
      ? CrmPipelineEntity.Lead
      : funnel === 'Negocio'
        ? CrmPipelineEntity.Negocio
        : undefined;
  if (data.pipelineId) {
    const found = await prisma.crmPipeline.findFirst({
      where: {
        id: data.pipelineId,
        organizationId,
        active: true,
        deletedAt: null,
        ...(expectedEntity ? { entity: expectedEntity } : {}),
      },
      select: { id: true },
    });
    if (!found) throw new AppError('Pipeline vinculado não encontrado.', 400);
  }
  if (data.pipelineStageId) {
    const found = await prisma.crmPipelineStage.findFirst({
      where: {
        id: data.pipelineStageId,
        pipeline: {
          organizationId,
          active: true,
          deletedAt: null,
          ...(expectedEntity ? { entity: expectedEntity } : {}),
        },
      },
      select: {
        id: true,
        name: true,
        pipelineId: true,
        isWon: true,
        isLost: true,
        probability: true,
        leadStatus: true,
      },
    });
    if (!found) throw new AppError('Etapa de pipeline vinculada não encontrada.', 400);
    // Etapa de outro pipeline que o informado: mesma resposta de "não encontrada" (sem distinguir).
    if (data.pipelineId && found.pipelineId !== data.pipelineId) {
      throw new AppError('Etapa de pipeline vinculada não encontrada.', 400);
    }
    // FIX-PIPELINES-21: etapa explícita sem pipelineId gravava par divergente —
    // no create pipelineId nascia null e no update ficava o pipeline anterior,
    // então a leitura sanitizava a etapa para null ("Sem estágio"). Devolve o
    // pipeline dono da etapa para o chamador gravar o par consistente.
    // FIX-PIPELINES-23: devolve também se a etapa é de fechamento (ganho/perdido),
    // para o create gravar closedAt igual aos demais caminhos de fechamento.
    // FIX-PIPELINES-25: e a probabilidade da etapa — create/update com etapa
    // explícita não sincronizavam `probability` (updateLeadStage e a sincronia
    // por status sincronizam), então mover para a etapa ganha por esta rota
    // mantinha a probabilidade antiga e o forecast ponderado/ordenação erravam.
    // FIX-PIPELINES-26: devolve a etapa explícita inteira — o update com
    // pipelineStageId sem status não sincronizava `status` a partir do
    // leadStatus da etapa nem registrava LeadStageHistory (updateLeadStage
    // faz os dois): mover para a etapa ganha por esta rota deixava o status
    // aberto e a transição fora do Aging/Sales Cycle. Etapa de fechamento
    // também inclui leadStatus de fechamento sem isWon/isLost (cancelados).
    return {
      stagePipelineId: found.pipelineId,
      stageIsClosing:
        found.isWon ||
        found.isLost ||
        isLeadClosingStatus(found.leadStatus ? fromPrismaLeadStatus(found.leadStatus) : undefined),
      stageProbability: found.probability,
      explicitStage: {
        id: found.id,
        name: found.name,
        probability: found.probability,
        isWon: found.isWon,
        isLost: found.isLost,
        leadStatus: found.leadStatus,
      },
    };
  }
  return {};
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
  if (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && cleanCopyIdentifier(value) === '')
  ) {
    return value === undefined ? undefined : null;
  }
  const parsed = new Date(
    typeof value === 'string' ? cleanCopyIdentifier(value) : (value as unknown as Date),
  );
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
    organizationId = cleanOrganizationId(organizationId);
    const where: Prisma.LeadWhereInput = { organizationId };
    if (status && cleanCopyIdentifier(status) !== '') {
      where.status = toPrismaLeadStatus(
        cleanStatusLabel(status),
      ) as unknown as Prisma.LeadWhereInput['status'];
    }
    if (funnel && cleanCopyIdentifier(funnel) !== '') {
      const cleanedFunnel = cleanCopyIdentifier(funnel);
      if (!['Lead', 'Negocio'].includes(cleanedFunnel)) {
        throw new AppError('funnel deve ser um funil válido.', 400);
      }
      where.funnel = cleanedFunnel as LeadFunnel;
    }
    query = query && cleanCopyIdentifier(query) !== '' ? cleanCopyIdentifier(query) : undefined;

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
        // FIX-LEADS-PAGINATION: desempate final determinístico — sem ele, leads
        // empatados em probability/lastInteraction/createdAt trocam de página
        // entre requisições (duplicam ou somem na paginação).
        { id: 'asc' },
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
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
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
    organizationId = cleanOrganizationId(organizationId);
    data = cleanLeadWriteData({ ...data, status: cleanStatusLabel(data.status) });
    await assertLeadRelationsInTenant(organizationId, data);
    // Sem funnel no payload, o default do schema é Lead — é esse o funil que os
    // refs explícitos de pipeline precisam respeitar (FIX-PIPELINES-20).
    const { stagePipelineId, stageIsClosing, stageProbability, explicitStage } =
      await assertLeadRelationsInTenant(organizationId, data, data.funnel ?? 'Lead');
    // FIX-PIPELINES-28: create com pipelineId explícito (customizado) e sem
    // pipelineStageId não resolvia a etapa correspondente ao status — nascia
    // "Sem estágio" nesse pipeline, sem probability da etapa nem
    // LeadStageHistory, e o attach legado (só pipelineId null) nunca corrige.
    // Resolve dentro do pipeline informado; etapa de outro pipeline (fallback
    // padrão do helper) não é aceita — o pipeline explícito prevalece.
    const matchedStage =
      !explicitStage && data.pipelineId
        ? await findMatchingPipelineStage(
            organizationId,
            toPrismaLeadStatus(data.status as LeadStatus) as PrismaLeadStatus,
            data.pipelineId,
            data.funnel ?? 'Lead',
          )
        : null;
    const resolvedStage =
      matchedStage && matchedStage.pipelineId === data.pipelineId ? matchedStage : null;
    const expectedCloseAt = normalizeExpectedCloseAt(data.expectedCloseAt);
    // FIX-PIPELINES-23: criar já fechado (status de fechamento ou etapa
    // ganho/perdido explícita) nascia com closedAt null — update/updateStatus/
    // updateLeadStage gravam closedAt no fechamento e os relatórios de
    // ganho/perdido no mês leem essa coluna, então o registro criado fechado
    // sumia do mês. Mesma fonte única de status fechado (DATA-004).
    // FIX-PIPELINES-30: o fechamento segue o status EFETIVO gravado — com
    // etapa explícita o leadStatus dela prevalece sobre o status do payload
    // (27ª frente), então criar na etapa aberta com status de fechamento no
    // payload nascia aberto mas com closedAt (ganho no mês de registro
    // aberto). Etapa sem leadStatus mantém o status do payload.
    const bornClosed =
      isLeadClosingStatus(
        explicitStage?.leadStatus ? fromPrismaLeadStatus(explicitStage.leadStatus) : data.status,
      ) ||
      stageIsClosing === true ||
      resolvedStage?.isWon === true ||
      resolvedStage?.isLost === true;
    const lead = await prisma.lead.create({
      data: {
        ...data,
        // FIX-LEADS-TENANT-2: id/soft-delete nunca vêm do payload.
        id: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deleteReason: undefined,
        ...(stagePipelineId && !data.pipelineId ? { pipelineId: stagePipelineId } : {}),
        ...(resolvedStage ? { pipelineStageId: resolvedStage.id } : {}),
        ...(bornClosed && !data.closedAt ? { closedAt: new Date() } : {}),
        // FIX-PIPELINES-25: probabilidade da etapa explícita, salvo override do caller.
        ...(stageProbability !== undefined && data.probability === undefined
          ? { probability: stageProbability }
          : {}),
        ...(resolvedStage && data.probability === undefined
          ? { probability: resolvedStage.probability }
          : {}),
        expectedCloseAt,
        // FIX-PIPELINES-27: criar com etapa explícita sincroniza o status pelo
        // leadStatus da etapa — o schema preenche status com o default
        // 'Lead Recebido', então nascer direto na etapa ganha gravava
        // closedAt/probability da etapa (23ª/25ª frentes) mas status aberto
        // divergente, fora do Kanban legado e dos relatórios por status.
        status: (explicitStage?.leadStatus ??
          toPrismaLeadStatus(
            data.status as LeadStatus,
          )) as unknown as Prisma.LeadCreateInput['status'],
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
    // FIX-PIPELINES-27: nascimento em etapa explícita também entra no
    // LeadStageHistory (Aging/Sales Cycle), como update/updateStatus fazem.
    if (explicitStage) {
      await recordStageTransition(
        organizationId,
        lead.id,
        explicitStage,
        stagePipelineId ?? data.pipelineId ?? null,
      );
    } else if (resolvedStage) {
      await recordStageTransition(organizationId, lead.id, resolvedStage, data.pipelineId ?? null);
    }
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
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
    data = cleanLeadWriteData({
      ...data,
      ...(data.status !== undefined ? { status: cleanStatusLabel(data.status) } : {}),
    });
    // FKs referenciadas pelo cliente validadas contra o tenant antes de qualquer escrita
    // (handoff 01A→04) — ver assertLeadRelationsInTenant no topo do arquivo.
    // FIX-LEADS-TENANT-20261215: em update parcial de só um dos vínculos, valida o par
    // EFETIVO (payload + valor atual) — trocar só o contato não pode deixar o lead com
    // contato de outra empresa, e vice-versa.
    let effectiveCompanyId = data.companyId;
    let effectiveContactId = data.contactId;
    if (
      (data.companyId === undefined) !== (data.contactId === undefined) &&
      (data.companyId !== undefined || data.contactId !== undefined)
    ) {
      const current = await prisma.lead.findFirst({
        where: { id, organizationId },
        select: { companyId: true, contactId: true },
      });
      effectiveCompanyId = data.companyId === undefined ? current?.companyId : data.companyId;
      effectiveContactId = data.contactId === undefined ? current?.contactId : data.contactId;
    }
    await assertLeadRelationsInTenant(organizationId, {
      ...data,
      companyId: effectiveCompanyId,
      contactId: effectiveContactId,
    });
    // FIX-PIPELINES-20: com refs explícitos de pipeline e sem funnel no payload, o
    // funil que vale é o atual do registro — uma leitura leve só nesse caso.
    // Registro inexistente/estrangeiro: sem funil conhecido, a checagem de entidade
    // é pulada e o update abaixo devolve o 404 de sempre (P2025).
    // FIX-LEADS-TENANT-20261215 + FIX-PIPELINES-20/21/22/34: valida par efetivo
    // (companyId/contactId) e refs de pipeline/funil numa leitura leve quando necessário.
    const needsCompanyContactLookup =
      (data.companyId !== undefined || data.contactId !== undefined);
    const needsPipelineLookup =
      data.funnel !== undefined ||
      data.pipelineId !== undefined ||
      data.pipelineStageId !== undefined;

    let funnelForPipelineRefs = data.funnel;
    let currentPipelineRefs: {
      funnel: LeadFunnel;
      pipelineId: string | null;
      pipelineStageId: string | null;
    } | null = null;
      data.funnel !== undefined ||
      data.pipelineId !== undefined ||
      data.pipelineStageId !== undefined
        where: { id, organizationId, deletedAt: null },
        select: { funnel: true, pipelineId: true, pipelineStageId: true },
      funnelForPipelineRefs ??= current?.funnel;
      currentPipelineRefs = current;
    // FIX-PIPELINES-22: `funnel` no payload genérico trocava o funil mantendo
    // pipeline/etapa do funil anterior — cross-funnel que board/updateLeadStage
    // rejeitam, registro sumindo do board do novo funil e conversão contornada
    // (sem timeline, sem guarda de fechado do convertLead; reverso idem).
    // Transição de funil só pelo convertLead; mesmo funil é no-op permitido
    // (formulário de edição pode reenviar o valor atual).
      data.funnel !== undefined &&
      currentPipelineRefs &&
      data.funnel !== currentPipelineRefs.funnel

    if (needsCompanyContactLookup || needsPipelineLookup) {
      const current = await prisma.lead.findFirst({
        select: {
          ...(needsCompanyContactLookup ? { companyId: true, contactId: true } : {}),
          ...(needsPipelineLookup
            ? { funnel: true, pipelineId: true, pipelineStageId: true }
            : {}),
        },
      });
      if (needsCompanyContactLookup) {
        effectiveCompanyId =
          data.companyId === undefined
            ? (current as { companyId?: string | null } | null)?.companyId
            : data.companyId;
        effectiveContactId =
          data.contactId === undefined
            ? (current as { contactId?: string | null } | null)?.contactId
            : data.contactId;
      }
      if (needsPipelineLookup && current) {
        const pipeCurrent = current as unknown as {
          funnel: LeadFunnel;
          pipelineId: string | null;
          pipelineStageId: string | null;
        };
        funnelForPipelineRefs ??= pipeCurrent.funnel;
        currentPipelineRefs = pipeCurrent;
      }
    }

    if (
    ) {
      throw new AppError(
        'Transição de funil não é permitida nesta rota; converta o lead em negócio pela conversão.',
        409,
      );
    // FIX-PIPELINES-21: trocar só o pipeline (ou limpá-lo) mantendo etapa do
    // pipeline anterior gravava o mesmo par divergente que a leitura sanitiza
    // para "Sem estágio". Sem etapa no payload, o pipeline novo precisa ser o
    // dono da etapa atual — senão 400, forçando o par consistente.
    }
    if (
      data.pipelineId !== undefined &&
      data.pipelineStageId === undefined &&
      currentPipelineRefs?.pipelineStageId &&
      currentPipelineRefs.pipelineId !== data.pipelineId
      throw new AppError('Etapa de pipeline vinculada não encontrada.', 400);
    // FIX-PIPELINES-34: limpar só a etapa (`pipelineStageId: null`, aceito pelo
    // optionalRef do leadSchema) contornava as guardas acima — a 21ª frente só
    // cobre trocar/limpar o pipeline mantendo a etapa, e a resolução da 29ª
    // frente exige etapa ausente, não nula. O registro ficava "Sem estágio"
    // dentro do pipeline atual com status/probability/closedAt da etapa
    // removida (ganho sem etapa, fora do board e do Aging) e sem
    // LeadStageHistory. Etapa não se remove nesta rota: mover para outra
    // etapa (explícita ou via status, omitindo pipelineStageId) é o caminho;
    // registro já sem etapa segue aceitando o null como no-op.
    ) {
    }
    if (data.pipelineStageId === null && currentPipelineRefs?.pipelineStageId) {
      throw new AppError(
        'A etapa de pipeline não pode ser removida nesta rota; mova o registro para outra etapa.',
        400,
      );
    const { stagePipelineId, stageIsClosing, stageProbability, explicitStage } =
      await assertLeadRelationsInTenant(organizationId, data, funnelForPipelineRefs);
    }
      await assertLeadRelationsInTenant(
        organizationId,
        {
          ...data,
          companyId: effectiveCompanyId,
          contactId: effectiveContactId,
        },
        funnelForPipelineRefs,
      );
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
      tracksField ||
      syncsPipelineToStatus ||
      data.status !== undefined ||
      data.pipelineStageId ||
      data.pipelineId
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
    // FIX-PIPELINES-32: reenviar o status ATUAL (formulário de edição completo,
    // com ou sem o pipeline atual junto) não é movimentação — a sincronia
    // CRM-011 resolvia a etapa pelo status gravado e movia o registro da etapa
    // customizada atual (sem leadStatus, ou segunda etapa com o mesmo
    // leadStatus) para a primeira etapa mapeada, sobrescrevendo probability,
    // recalculando closedAt e registrando transição fantasma no histórico.
    // Mesma classe da 31ª frente (pipeline atual sem status), pelo caminho do
    // status: só sincroniza/resolve etapa quando o status muda de fato (ou o
    // pipeline troca, caso da 29ª frente). Registro inexistente mantém o
    // comportamento anterior (o update devolve o 404 de sempre).
    const statusChanged =
      data.status === undefined || !previousLead || prismaStatus !== previousLead.status;
    const matchedStage =
      syncsPipelineToStatus && statusChanged
        ? await findMatchingPipelineStage(
            organizationId,
            prismaStatus as unknown as PrismaLeadStatus | undefined,
            previousLead?.pipelineId,
            previousLead?.funnel,
          )
        : null;
    // FIX-PIPELINES-29: update com pipelineId explícito e sem pipelineStageId
    // desligava a sincronia CRM-011 (syncsPipelineToStatus exige pipelineId
    // ausente): reenviar o pipeline atual junto do status novo gravava só o
    // status, com etapa/probability congeladas e sem LeadStageHistory; e
    // mover para pipeline novo sem etapa (registro ainda sem etapa, caso não
    // bloqueado pela 21ª frente) nascia "Sem estágio" nele. Mesmo remédio da
    // 28ª frente no create: resolve a etapa do status efetivo (payload ou
    // atual) dentro do pipeline informado, sem aceitar o fallback padrão.
    // FIX-PIPELINES-31: a resolução acima só vale quando há algo para
    // sincronizar — status novo no payload ou troca de pipeline. Reenviar o
    // pipeline ATUAL sem status (formulário de edição) resolvia a etapa pelo
    // status gravado e movia o registro da etapa customizada atual (sem
    // leadStatus, ou segunda etapa com o mesmo leadStatus) para a primeira
    // etapa mapeada, sobrescrevendo probability e registrando transição
    // fantasma no histórico sem nenhuma intenção de movimentação.
    const explicitPipelineStageCandidate =
      data.pipelineId &&
      data.pipelineStageId === undefined &&
      ((data.status !== undefined && statusChanged) || data.pipelineId !== previousLead?.pipelineId)
        ? await findMatchingPipelineStage(
            organizationId,
            (prismaStatus ?? previousLead?.status) as unknown as PrismaLeadStatus | undefined,
            data.pipelineId,
            previousLead?.funnel ?? funnelForPipelineRefs,
          )
        : null;
    const resolvedPipelineStage =
      explicitPipelineStageCandidate &&
      explicitPipelineStageCandidate.pipelineId === data.pipelineId
        ? explicitPipelineStageCandidate
        : null;
    // FIX-PIPELINES-30: idem update — etapa explícita sem status sincroniza
    // o status pelo leadStatus dela (26ª frente), mas o closedAt seguia o
    // status ANTERIOR: voltar do ganho para a etapa aberta reabria o status
    // mantendo o closedAt (a 24ª frente só cobria o mock sem status anterior
    // de fechamento). Com etapa explícita e sem status no payload, quem
    // decide o fechamento é a etapa.
    const effectiveClosing =
      data.status !== undefined
        ? isClosingNow
        : explicitStage
          ? stageIsClosing === true
          : isLeadClosingStatus(
              previousLead ? fromPrismaLeadStatus(previousLead.status) : undefined,
            );
    // FIX-PIPELINES-35: reenviar a etapa ATUAL (formulário de edição completo
    // com pipelineStageId junto do campo editado) não é movimentação — a
    // sincronia das frentes 25/26 sobrescrevia a probability customizada
    // com a da etapa, trocava o status pelo leadStatus dela e recalculava
    // o closedAt, sem intenção de mover (mesma classe das frentes
    // 11/31/32/33 nos demais caminhos). Etapa igual à atual: sem sincronia;
    // status novo no payload continua mandando pelos caminhos de status.
    const explicitStageIsCurrent =
      explicitStage !== undefined && previousLead?.pipelineStageId === explicitStage.id;
    let lead: Prisma.LeadGetPayload<Record<string, never>>;
    try {
      lead = await prisma.lead.update({
        // deletedAt: null — registro soft-deleted não é editável/movível por esta rota.
        // Com sincronia de etapa, guarda otimista na etapa anterior (concorrência).
        where: {
          id,
          organizationId,
          prismaStatus as unknown as PrismaLeadStatus | undefined,
          previousLead?.pipelineId,
        )
      : null;
    const lead = await prisma.lead.update({
      where: { id, organizationId },
      data: {
        ...data,
        id: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deleteReason: undefined,
        expectedCloseAt,
        ...(data.status ? { status: prismaStatus } : {}),
        // Mesma lógica de closedAt de updateStatus (ver comentário lá) — este método também
        // aceita `status` no payload, então precisa manter a mesma garantia.
        ...(data.status ? { closedAt: isClosingNow ? new Date() : null } : {}),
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
          deletedAt: null,
          ...((syncsPipelineToStatus || resolvedPipelineStage) && previousLead
            ? { pipelineStageId: previousLead.pipelineStageId }
            : {}),
          // FIX-PIPELINES-22: com funnel no payload, o funil lido precisa continuar
          // sendo o atual na escrita (conversão concorrente não é sobrescrita).
          ...(data.funnel !== undefined && currentPipelineRefs
            ? { funnel: currentPipelineRefs.funnel }
            : {}),
        },
        data: {
          ...data,
          id: undefined,
          deletedAt: undefined,
          deletedBy: undefined,
          deleteReason: undefined,
          ...(stagePipelineId && !data.pipelineId ? { pipelineId: stagePipelineId } : {}),
          // FIX-PIPELINES-25: idem create — etapa explícita sincroniza a
          // probabilidade, salvo override explícito do caller no mesmo payload.
          ...(stageProbability !== undefined &&
          data.probability === undefined &&
          !explicitStageIsCurrent
            ? { probability: stageProbability }
            : {}),
          expectedCloseAt,
          // FIX-PIPELINES-26: etapa explícita sem status sincroniza o status
          // pelo leadStatus da etapa (status explícito do caller prevalece).
          ...(data.status
            ? { status: prismaStatus }
            : explicitStage?.leadStatus && !explicitStageIsCurrent
              ? { status: explicitStage.leadStatus }
              : {}),
          // Mesma lógica de closedAt de updateStatus (ver comentário lá) — este método também
          // aceita `status` no payload, então precisa manter a mesma garantia.
          // closedAt preservado se já estava fechado: re-gravar status fechado não pode
          // deslocar o mês do ganho/perdido nos relatórios (ver updateStatus).
          // FIX-PIPELINES-24: etapa explícita ganho/perdido sem status (ou com status
          // aberto) também fecha — o create já gravava closedAt nesse caso (23ª frente),
          // mas o update só olhava o status: mover para a etapa ganha por esta rota
          // deixava closedAt null e o ganho sumia do mês; mover de volta para etapa
          // aberta sem status mantinha o closedAt de um registro reaberto. Qualquer
          // sinal de fechamento (status ou etapa) fecha; sem nenhum, reabre.
          ...((data.status && statusChanged) ||
          (data.pipelineStageId && !explicitStageIsCurrent) ||
          resolvedPipelineStage
            ? {
                closedAt:
                  effectiveClosing ||
                  stageIsClosing === true ||
                  resolvedPipelineStage?.isWon === true ||
                  resolvedPipelineStage?.isLost === true
                    ? (previousLead?.closedAt ?? new Date())
                    : null,
              }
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
          // FIX-PIPELINES-29: etapa resolvida no pipeline explícito, com
          // probability salvo override do caller (como na etapa explícita).
          ...(resolvedPipelineStage
            ? {
                pipelineStageId: resolvedPipelineStage.id,
                ...(data.probability === undefined
                  ? { probability: resolvedPipelineStage.probability }
                  : {}),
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
      if (
        (((syncsPipelineToStatus || resolvedPipelineStage) && previousLead) ||
          (data.funnel !== undefined && currentPipelineRefs)) &&
        isPrismaRecordNotFound(error)
      ) {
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
    // FIX-PIPELINES-29: idem etapa resolvida no pipeline explícito.
    if (
      resolvedPipelineStage &&
      previousLead &&
      previousLead.pipelineStageId !== resolvedPipelineStage.id
    ) {
      await recordStageTransition(
        organizationId,
        id,
        {
          id: resolvedPipelineStage.id,
          name: resolvedPipelineStage.name,
          probability: resolvedPipelineStage.probability,
          isWon: resolvedPipelineStage.isWon,
          isLost: resolvedPipelineStage.isLost,
        },
        resolvedPipelineStage.pipelineId,
      );
    }
    // FIX-PIPELINES-26: transição por etapa explícita também entra no histórico.
    if (explicitStage && previousLead && previousLead.pipelineStageId !== explicitStage.id) {
      await recordStageTransition(
        organizationId,
        id,
        explicitStage,
        stagePipelineId ?? previousLead.pipelineId,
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
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
    newStatus = cleanStatusLabel(newStatus);
    if (extraFields) {
      extraFields = {
        ...extraFields,
        ...('owner' in extraFields ? { owner: cleanRef(extraFields.owner) } : {}),
        ...('tags' in extraFields ? { tags: cleanTags(extraFields.tags) } : {}),
      };
    }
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
    // FIX-PIPELINES-33: reenviar o status ATUAL por este caminho (Kanban legado,
    // agente de IA ou batch com owner/tags) não é movimentação — a sincronia
    // resolvia a etapa pelo status gravado e movia o registro da etapa
    // customizada atual (sem leadStatus, ou segunda etapa com o mesmo
    // leadStatus) para a primeira etapa mapeada, sobrescrevendo probability,
    // recalculando closedAt e registrando transição/timeline fantasma. Mesma
    // classe das frentes 31/32 no update(), aqui no updateStatus: só
    // sincroniza etapa quando o status muda de fato; extraFields seguem na
    // mesma escrita.
    const statusChanged = prismaStatus !== currentLead.status;
    const matchedStage = statusChanged
      ? await findMatchingPipelineStage(
          organizationId,
          prismaStatus as unknown as PrismaLeadStatus | undefined,
          currentLead.pipelineId,
          currentLead.funnel,
        )
      : null;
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
          // FIX-PIPELINES-33: sem mudança de status, closedAt é preservado como está.
          closedAt: isClosingNow
            ? (currentLead.closedAt ?? new Date())
            : statusChanged
              ? null
              : currentLead.closedAt,
          ...(matchedStage
            ? {
                pipelineId: matchedStage.pipelineId,
                pipelineStageId: matchedStage.id,
                probability: matchedStage.probability,
              }
            : {}),
          ...(extraFields?.owner !== undefined ? { owner: extraFields.owner } : {}),
          ...(extraFields?.tags !== undefined ? { tags: extraFields.tags } : {}),
          // FIX-PIPELINES-33: reenvio do mesmo status não gera timeline de movimentação.
          ...(statusChanged
            ? {
                timeline: {
                  create: {
                    type: 'movement',
                    description: `Lead movido de '${previousStatusLabel}' para '${newStatus}'`,
                  },
                },
              }
            : {}),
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
    organizationId = cleanOrganizationId(organizationId);
    id = cleanLeadId(id);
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
    organizationId = cleanOrganizationId(organizationId);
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

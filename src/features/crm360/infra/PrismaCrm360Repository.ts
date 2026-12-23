import {
  CrmDocumentStatus,
  CrmPipelineEntity,
  LeadFunnel,
  LeadStatus,
  type Prisma,
} from '@prisma/client';
import {
  fromPrismaActivityStatus,
  fromPrismaActivityType,
  fromPrismaLeadStatus,
  LEAD_CLOSING_STATUSES,
  toPrismaLeadStatus,
} from '../../../lib/enumMap.js';
import { prisma } from '../../../lib/prisma.js';
import type { StripeChargePort } from '../../../shared/contracts/stripeCharge.contract.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { recordLeadFieldChanges } from '../../../shared/services/leadFieldChangeHistory.service.js';
import { recordStageTransition } from '../../../shared/services/leadStageHistory.service.js';
import { ensureManualDealClosureAllowed } from '../../crm/application/dealClosureGate.js';
import { prismaDealClosureGate } from '../../crm/infra/PrismaDealClosureGate.js';
import type {
  CrmDealItemInput,
  CrmDocumentInput,
  CrmDocumentSignatureRequestInput,
  CrmDocumentUpdateInput,
  CrmProductInput,
} from '../crm360.schema.js';
import type {
  CrmCommercialDocument,
  CrmCommercialDocumentVersionDTO,
  CrmDealItem,
  CrmOverviewData,
  CrmPipeline,
  CrmProduct,
  CrmPublicDocumentView,
} from '../crm360.types.js';
import type { ICrm360Repository } from '../domain/ICrm360Repository.js';
import { roundMoney } from './crm360Calculations.js';
import { DEAL_STAGES, type DefaultStage, LEAD_STAGES } from './defaultPipelineStages.js';
import { PrismaCrmDealItemsRepository } from './PrismaCrmDealItemsRepository.js';
import { PrismaCrmDocumentRepository } from './PrismaCrmDocumentRepository.js';

/**
 * FIX-PIPELINES-46: fronteira direta do repositório (chamador interno/IA sem
 * passar pelo controller, que já limpa em FIX-PIPELINES-38/39/45) — cópia de
 * PDF/planilha/página traz tenant/funil/pipeline/lead/etapa/data/ator em
 * largura total ou com zero-width: tenant fantasma esvaziava board/overview
 * em silêncio, mover/converter virava 404 falso e ator só-invisível passava
 * como identificado no gate de ganho. NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave são removidos; só-invisível vale como ausente.
 */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

function requireCopyText(value: unknown, label: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) throw new AppError(`${label} é obrigatório.`, 400);
  return cleaned;
}

/**
 * FIX-PIPELINES-48: id legado/importado de etapa/lead gravado na variante de
 * cópia — a entrada já chega limpa (FIX-PIPELINES-46), então o lookup exato
 * não achava o registro variante (mover/converter estourava não-encontrado).
 * Sem match exato (P2025), procura a mesma identidade na forma limpa entre
 * os registros da organização (só neste caminho raro) e devolve o registro
 * com o id real gravado, que é o que as escritas/históricos devem usar.
 * Inexistente de verdade relança o erro original.
 */
async function findStageByCleanId(organizationId: string, stageId: string) {
  const where = { pipeline: { organizationId, active: true, deletedAt: null } };
  try {
    return await prisma.crmPipelineStage.findFirstOrThrow({
      where: { id: stageId, ...where },
      include: { pipeline: true },
    });
  } catch (error) {
    if (!isPrismaRecordNotFound(error)) throw error;
    const candidates = await prisma.crmPipelineStage.findMany({
      where,
      include: { pipeline: true },
    });
    const found = candidates.find((candidate) => cleanCopyText(candidate.id) === stageId);
    if (!found) throw error;
    return found;
  }
}

async function findLeadByCleanId(organizationId: string, leadId: string) {
  try {
    return await prisma.lead.findFirstOrThrow({
      where: { id: leadId, organizationId, deletedAt: null },
    });
  } catch (error) {
    if (!isPrismaRecordNotFound(error)) throw error;
    const candidates = await prisma.lead.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true },
    });
    const found = candidates.find((candidate) => cleanCopyText(candidate.id) === leadId);
    if (!found) throw error;
    return prisma.lead.findFirstOrThrow({
      where: { id: found.id, organizationId, deletedAt: null },
    });
  }
}

// DATA-004 (Sprint 05/Onda 17): derivado da mesma fonte única usada por PrismaLeadRepository
// (update()/updateStatus()) — antes desta correção esta lista tinha só 2 status (Ganhos/Perdidos),
// diferente da lista de 4 usada por updateStatus(), então um piloto cancelado por este caminho
// (PUT /api/crm/records/:id/stage) continuava contando como "negócio aberto" em openDeals/pipelineValue.
const CLOSED_DEAL_STATUSES: LeadStatus[] = [...LEAD_CLOSING_STATUSES].map(
  (label) => toPrismaLeadStatus(label) as LeadStatus,
);

// FIX-PIPELINES-37: os KPIs do overview decidiam aberto/ganho/perdido só pelo
// `status`, mas etapa isWon/isLost com leadStatus remapeado para status aberto
// (customização/importação — o mesmo caso da FIX-PIPELINES-36 na escrita)
// contava como negócio aberto: inflava openDeals/pipelineValue/forecast e
// sumia de wonDeals/lostDeals/conversionRate. Ganho/perdido é pela flag da
// etapa ou pelo status; aberto exige os dois abertos (sem etapa = legado,
// decide o status). Cancelado segue fora de lostDeals como antes — só entra
// isLost com status aberto remapeado.
const OPEN_DEAL_WHERE: Prisma.LeadWhereInput = {
  status: { notIn: CLOSED_DEAL_STATUSES },
  OR: [{ pipelineStageId: null }, { pipelineStage: { is: { isWon: false, isLost: false } } }],
};
const WON_DEAL_WHERE: Prisma.LeadWhereInput = {
  OR: [{ status: LeadStatus.Negocios_Ganhos }, { pipelineStage: { is: { isWon: true } } }],
};
const LOST_DEAL_WHERE: Prisma.LeadWhereInput = {
  OR: [
    { status: LeadStatus.Negocios_Perdidos },
    {
      status: { notIn: CLOSED_DEAL_STATUSES },
      pipelineStage: { is: { isLost: true } },
    },
  ],
};

/**
 * FIX-PIPELINES-DEALS-2-20261215 (concorrência): as transições leem o estado anterior,
 * validam e só depois escrevem. Sem guarda otimista no `where`, duas movimentações
 * simultâneas do mesmo registro passavam as duas (last-write-wins) e gravavam histórico
 * das duas — inclusive fechando/reabrindo por cima uma da outra. A guarda
 * (`pipelineStageId`/`funnel` anteriores no `where`) faz a 2ª escrita não encontrar a
 * linha no estado esperado (P2025), convertido aqui em 409 explícito, sem histórico.
 */
/**
 * FIX-PIPELINES-12: dado inconsistente (importação/legado) pode apontar
 * `pipelineStageId` para etapa de OUTRO pipeline (inclusive de outra organização) e
 * company/contact de outra organização/soft-deleted. O include expunha a relação
 * estrangeira e o card caía em coluna errada/nenhuma. A leitura sanitiza: relação
 * inconsistente vira null (lead continua visível, cai em "Sem estágio"), sem esconder
 * o registro nem vazar dado de outro tenant.
 */
export function sanitizeLeadRelations<
  T extends {
    organizationId: string;
    pipelineId: string | null;
    pipelineStageId: string | null;
    pipelineStage?: { pipelineId: string } | null;
    company?: { organizationId?: string; deletedAt?: Date | null } | null;
    contact?: { organizationId?: string; deletedAt?: Date | null } | null;
  },
>(lead: T): T {
  // FIX-PIPELINES-47: relação legada/importada gravada na variante de cópia
  // (pipelineId/organizationId fullwidth ou com zero-width) é a mesma relação
  // — comparar cru anulava etapa/empresa/contato consistentes. Só-invisível
  // continua inconsistente: forma limpa vazia não casa com nada.
  const cleanPipelineId = cleanCopyText(lead.pipelineId);
  const stageConsistent =
    !lead.pipelineStage ||
    (cleanPipelineId !== '' && cleanCopyText(lead.pipelineStage.pipelineId) === cleanPipelineId);
  const cleanOrganizationId = cleanCopyText(lead.organizationId);
  const companyConsistent =
    !lead.company ||
    (cleanOrganizationId !== '' &&
      cleanCopyText(lead.company.organizationId) === cleanOrganizationId &&
      !lead.company.deletedAt);
  const contactConsistent =
    !lead.contact ||
    (cleanOrganizationId !== '' &&
      cleanCopyText(lead.contact.organizationId) === cleanOrganizationId &&
      !lead.contact.deletedAt);
  if (stageConsistent && companyConsistent && contactConsistent) return lead;
  return {
    ...lead,
    ...(stageConsistent ? {} : { pipelineStage: null, pipelineStageId: null }),
    ...(companyConsistent ? {} : { company: null }),
    ...(contactConsistent ? {} : { contact: null }),
  };
}

function isPrismaRecordNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2025'
  );
}

/**
 * FIX-CRM-RECEITA-43 — fronteira do repositório principal: os sub-repositórios
 * (documentos/itens) já casavam `organizationId` em variante de cópia
 * (fullwidth/zero-width de PDF/planilha) e filtravam soft-delete, mas este
 * repositório seguia cru — org em variante consultava tenant fantasma e
 * provisionava pipelines nele via `ensureDefaultPipelines`; pipeline
 * excluído seguia listável contando leads excluídos por etapa; atividade de
 * lead excluído inflava KPI/foco do overview; empresa/contato excluídos
 * vazavam embutidos nos negócios. Só-invisível vale ausente: falha explícito
 * antes de qualquer consulta, sem inventar tenant.
 */
function cleanCopyValue(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

function requireCleanId(value: string, label: string): string {
  const cleaned = cleanCopyValue(value);
  if (!cleaned) throw new AppError(`${label} é obrigatório e inválido.`, 400);
  return cleaned;
}

function requireCleanOrganizationId(organizationId: string): string {
  return requireCleanId(organizationId, 'organizationId');
}

/** Relação embutida soft-deleted vale ausente (null), sem derrubar o registro dono. */
function aliveOrNull<T extends { deletedAt?: Date | null }>(relation: T | null): T | null {
  return relation && !relation.deletedAt ? relation : null;
}

/**
 * Onda 43 (achado da auditoria de N+1 da Onda 42, seção "observação relacionada"): esta função é
 * chamada em TODA leitura do CRM360 (getOverviewData/getPipelines/getBoardLeads — as 3 rotas de
 * listagem mais usadas do módulo), não só na primeira vez. Antes desta correção, isso significava
 * um `upsert` (sempre grava uma linha, mesmo sem nenhuma mudança real) + uma releitura completa do
 * pipeline com estágios, por pipeline, em toda chamada — uma dezena de round-trips de
 * escrita/leitura desnecessários toda vez que alguém abre o board/pipelines/overview, mesmo quando
 * o pipeline já está provisionado e nenhum lead legado precisa migrar.
 *
 * Fast path: se o pipeline já existe com os estágios certos e as flags que este `update` sempre
 * grava (`active`/`isDefault`/`entity`/`sortOrder`) já batem, devolve o que já foi lido, sem tocar
 * em nada. Só cai no caminho antigo (upsert + provisionamento de estágio) quando falta algo de
 * verdade — primeira vez da organização, ou um estágio novo que a lista `stages` ganhou desde a
 * última leitura. `attachLegacyRecords` (chamada por quem invoca esta função) continua rodando
 * sempre, sem alteração — é o mecanismo real de atribuição de pipeline/estágio a lead (todo lead
 * nasce com `pipelineId: null`; não é uma migração única de dado legado, apesar do nome).
 */
async function upsertDefaultPipeline(
  organizationId: string,
  name: string,
  entity: CrmPipelineEntity,
  sortOrder: number,
  stages: DefaultStage[],
) {
  let existing = await prisma.crmPipeline.findUnique({
    where: { organizationId_name: { organizationId, name } },
    include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
  });

  // FIX-PIPELINES-47: pipeline padrão legado/importado com nome na variante
  // de cópia (fullwidth/zero-width) não casava o findUnique exato — o upsert
  // criava um segundo pipeline padrão limpo, órfão do histórico/etapas do
  // variante. Sem match exato, procura a mesma identidade na forma limpa
  // entre os pipelines da organização (só neste caminho raro: primeira vez
  // ou variante; o fast path provisionado não paga a varredura).
  if (!existing) {
    const candidates = await prisma.crmPipeline.findMany({
      where: { organizationId },
      include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    });
    existing = candidates.find((candidate) => cleanCopyText(candidate.name) === name) ?? null;
  }

  // FIX-PIPELINES-DEALS-4: contagem de estágios não prova provisionamento — pipeline com
  // estágios customizados em igual/maior número, mas sem um código padrão, passava no fast
  // path e a etapa padrão faltante nunca era criada (board sem a coluna, status sem mapa).
  // Pipeline default soft-deleted também não é fast path: é restaurado pelo upsert abaixo.
  // FIX-PIPELINES-47: código de etapa variante é o mesmo código padrão —
  // comparar cru recriava a etapa duplicada na forma limpa.
  const existingCodes = new Set(existing?.stages.map((stage) => cleanCopyText(stage.code)) ?? []);
  const hasAllDefaultStages = stages.every((stage) => existingCodes.has(stage.code));
  if (
    existing?.active &&
    !existing.deletedAt &&
    existing.isDefault &&
    existing.entity === entity &&
    existing.sortOrder === sortOrder &&
    hasAllDefaultStages
  ) {
    return existing;
  }

  const pipeline = await prisma.crmPipeline.upsert({
    where: { organizationId_name: { organizationId, name } },
    // Pipeline padrão soft-deleted revive no provisionamento — sem isto o
    // board/overview seguiam servindo um pipeline excluído.
    update: { active: true, isDefault: true, entity, sortOrder, deletedAt: null },
    create: {
      name,
      entity,
      isDefault: true,
      sortOrder,
      organizationId,
      stages: {
        create: stages.map((stage, index) => ({ ...stage, sortOrder: index })),
      },
    },
    include: { stages: { orderBy: { sortOrder: 'asc' } } },
  });
  // FIX-PIPELINES-47: pipeline variante existente é restaurado no próprio
  // registro (update por id) — upsert pelo nome limpo criaria o duplicado.
  const restoreData = {
    active: true,
    isDefault: true,
    entity,
    sortOrder,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
  };
  const pipeline =
    existing && existing.name !== name && cleanCopyText(existing.name) === name
      ? await prisma.crmPipeline.update({
          where: { id: existing.id },
          data: restoreData,
          include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        })
      : await prisma.crmPipeline.upsert({
          where: { organizationId_name: { organizationId, name } },
          update: restoreData,
          create: {
            name,
            entity,
            isDefault: true,
            sortOrder,
            organizationId,
            stages: {
              create: stages.map((stage, index) => ({ ...stage, sortOrder: index })),
            },
          },
          include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        });

  const pipelineCodes = new Set(pipeline.stages.map((stage) => cleanCopyText(stage.code)));
  const missingStages = stages
    .map((stage, index) => ({ stage, index }))
    .filter(({ stage }) => !pipelineCodes.has(stage.code));
  if (missingStages.length === 0) {
    return pipeline;
  }

  await prisma.crmPipelineStage.createMany({
    data: missingStages.map(({ stage, index }) => ({
      ...stage,
      sortOrder: index,
      pipelineId: pipeline.id,
    })),
    skipDuplicates: true,
  });

  return prisma.crmPipeline.findFirstOrThrow({
    where: { id: pipeline.id, organizationId },
    include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
  });
}

async function attachLegacyRecords(
  organizationId: string,
  pipeline: Awaited<ReturnType<typeof upsertDefaultPipeline>>,
  funnel: LeadFunnel,
  defaultStages: DefaultStage[],
) {
  // TAREFA-SANEAMENTO-018 (BT360-DT-0024): esta função roda em TODA leitura do CRM360
  // (getOverviewData/getPipelines/getBoardLeads/convertLead). Sem este pre-check, cada
  // chamada disparava um `updateMany` por estágio do funil (6 em Leads + 12 em Negócios =
  // até 18 escritas) mesmo quando nenhum lead estava pendente de atribuição — o maior
  // custo de escrita do módulo em regime permanente. Um único `count` resolve: se não
  // existe lead órfão (pipelineId null) cujo status case com algum estágio, nenhum
  // `updateMany` teria efeito e o loop inteiro é pulado.
  const stageStatuses = [
    ...new Set(
      pipeline.stages
        .map((stage) => stage.leadStatus)
        .filter((status): status is LeadStatus => status != null),
    ),
  ];
  if (stageStatuses.length === 0) return;

  const pendingOrphans = await prisma.lead.count({
    where: {
      organizationId,
      funnel,
      pipelineId: null,
      deletedAt: null,
      status: { in: stageStatuses },
      deletedAt: null,
    },
  });
  if (pendingOrphans === 0) return;

  // FIX-PIPELINES-15: estágio customizado com o mesmo leadStatus de um padrão e
  // sortOrder menor roubava o attach do legado (primeiro updateMany vence, os demais
  // não encontram pipelineId null). Etapa de código padrão tem precedência
  // determinística sobre customizada com status duplicado.
  const defaultCodes = new Set(defaultStages.map((stage) => stage.code));
  const orderedStages = [...pipeline.stages].sort(
    (a, b) =>
      Number(defaultCodes.has(cleanCopyText(b.code))) -
      Number(defaultCodes.has(cleanCopyText(a.code))),
  );
  for (const stage of orderedStages) {
    if (!stage.leadStatus) continue;
    // FIX-PIPELINES-9: probabilidade customizada do registro legado não pode ser
    // sobrescrita pela da etapa ao anexar — só quem está sem probabilidade recebe a da etapa.
    await prisma.lead.updateMany({
      where: {
        organizationId,
        funnel,
        status: stage.leadStatus,
        pipelineId: null,
        deletedAt: null,
        probability: null,
      },
      data: { pipelineId: pipeline.id, pipelineStageId: stage.id, probability: stage.probability },
    });
    await prisma.lead.updateMany({
      where: {
        organizationId,
        funnel,
        status: stage.leadStatus,
        pipelineId: null,
        deletedAt: null,
      },
      data: { pipelineId: pipeline.id, pipelineStageId: stage.id },
    });
  }
}

export async function ensureDefaultPipelines(rawOrganizationId: string) {
  const organizationId = requireCleanOrganizationId(rawOrganizationId);
export async function ensureDefaultPipelines(organizationIdRaw: string) {
  const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
  const leadPipeline = await upsertDefaultPipeline(
    organizationId,
    'Funil de Leads',
    CrmPipelineEntity.Lead,
    0,
    LEAD_STAGES,
  );
  const dealPipeline = await upsertDefaultPipeline(
    organizationId,
    'Funil de Negócios',
    CrmPipelineEntity.Negocio,
    1,
    DEAL_STAGES,
  );
  await attachLegacyRecords(organizationId, leadPipeline, LeadFunnel.Lead, LEAD_STAGES);
  await attachLegacyRecords(organizationId, dealPipeline, LeadFunnel.Negocio, DEAL_STAGES);
  return { leadPipeline, dealPipeline };
}

/**
 * Fachada estável do repositório CRM360 (implementa `ICrm360Repository`). Mantém overview,
 * pipelines, board e transições de estágio/lead; delega documentos comerciais a
 * `PrismaCrmDocumentRepository` e catálogo/itens de negócio a `PrismaCrmDealItemsRepository`
 * (extração da refatoração de hotspot — Onda 3, handoff 00→04 — sem mudança de comportamento).
 */
export class PrismaCrm360Repository implements ICrm360Repository {
  private readonly documents: PrismaCrmDocumentRepository;
  private readonly dealItems: PrismaCrmDealItemsRepository;

  constructor(stripeChargePort: StripeChargePort) {
    this.documents = new PrismaCrmDocumentRepository(stripeChargePort);
    this.dealItems = new PrismaCrmDealItemsRepository();
  }

  // FIX-CRM-RECEITA-41: soft-deleted (excluído/fundido na dedup) fora de KPI,
  // pipelineValue/weighted, recentes, stageCounts, atividades, documentos
  // pendentes e board — mesmo filtro que getDeals/transições já aplicavam.
  async getOverviewData(rawOrganizationId: string): Promise<CrmOverviewData> {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
  async getOverviewData(organizationIdRaw: string): Promise<CrmOverviewData> {
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
    await ensureDefaultPipelines(organizationId);
    const now = new Date();
    const startToday = new Date(now);
    startToday.setHours(0, 0, 0, 0);
    const endToday = new Date(startToday);
    endToday.setDate(endToday.getDate() + 1);

    const [
      leads,
      openDeals,
      wonDeals,
      lostDeals,
      pipelineValue,
      overdueActivities,
      todayActivities,
      pendingDocuments,
      focusActivities,
      recentDeals,
      stageCounts,
      // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    ] = await prisma.$transaction([
      prisma.lead.count({ where: { organizationId, funnel: LeadFunnel.Lead, deletedAt: null } }),
      prisma.lead.count({
        where: {
          organizationId,
          funnel: LeadFunnel.Negocio,
          deletedAt: null,
          status: { notIn: CLOSED_DEAL_STATUSES },
          ...OPEN_DEAL_WHERE,
        },
      }),
      prisma.lead.count({
        where: {
          organizationId,
          funnel: LeadFunnel.Negocio,
          deletedAt: null,
          status: LeadStatus.Negocios_Ganhos,
          ...WON_DEAL_WHERE,
        },
      }),
      prisma.lead.count({
        where: {
          organizationId,
          funnel: LeadFunnel.Negocio,
          deletedAt: null,
          status: LeadStatus.Negocios_Perdidos,
          ...LOST_DEAL_WHERE,
        },
      }),
      prisma.lead.findMany({
        where: {
          organizationId,
          funnel: LeadFunnel.Negocio,
          deletedAt: null,
          status: { notIn: CLOSED_DEAL_STATUSES },
          ...OPEN_DEAL_WHERE,
        },
        select: { amount: true, probability: true },
      }),
      // FIX-PIPELINES-9: atividade soft-deleted ou de lead soft-deleted/de outra
      // organização não entra em KPI nem no foco — inflava overdue/today e expunha
      // lead excluído no cockpit.
      prisma.activity.count({
        where: {
          organizationId,
          deletedAt: null,
          lead: { organizationId, deletedAt: null },
          status: { in: ['Pendente', 'Em_andamento'] },
          deletedAt: null,
          lead: { deletedAt: null },
          date: { lt: startToday },
        },
      }),
      prisma.activity.count({
        where: {
          organizationId,
          deletedAt: null,
          lead: { organizationId, deletedAt: null },
          status: { in: ['Pendente', 'Em_andamento'] },
          deletedAt: null,
          lead: { deletedAt: null },
          date: { gte: startToday, lt: endToday },
        },
      }),
      prisma.crmCommercialDocument.count({
        where: {
          organizationId,
          deletedAt: null,
          status: {
            in: [
              CrmDocumentStatus.Rascunho,
              CrmDocumentStatus.Enviado,
              CrmDocumentStatus.Visualizado,
            ],
          },
        },
      }),
      prisma.activity.findMany({
        where: {
          organizationId,
          status: { in: ['Pendente', 'Em_andamento'] },
          deletedAt: null,
          lead: { deletedAt: null },
        },
        orderBy: [{ date: 'asc' }, { time: 'asc' }],
          lead: { organizationId, deletedAt: null },
        orderBy: [{ date: 'asc' }, { time: 'asc' }, { id: 'asc' }],
        take: 12,
        include: { lead: { include: { company: true, contact: true } } },
      }),
      prisma.lead.findMany({
        where: { organizationId, funnel: LeadFunnel.Negocio, deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: 8,
        include: { company: true, contact: true, pipelineStage: true },
      }),
      prisma.lead.groupBy({
        where: { organizationId, deletedAt: null },
        by: ['funnel', 'status'],
        _count: { _all: true },
        _sum: { amount: true },
        orderBy: [{ funnel: 'asc' }, { status: 'asc' }],
      }),
    ]);

    // FIX-PIPELINES-14: amount negativo (legado/importação) subtraía do pipeline e do
    // forecast como se fosse deal válido; valor de oportunidade é >= 0.
    const dealAmount = (amount: number | null) => Math.max(0, amount ?? 0);
    const totalPipeline = pipelineValue.reduce((sum, deal) => sum + dealAmount(deal.amount), 0);
    // Probabilidade fora de 0..100 (dado legado/importado) distorcia o forecast ponderado.
    const weightedPipeline = pipelineValue.reduce((sum, deal) => {
      const probability = Math.min(100, Math.max(0, deal.probability ?? 0));
      return sum + dealAmount(deal.amount) * (probability / 100);
    }, 0);

    return {
      kpis: {
        leads,
        openDeals,
        wonDeals,
        lostDeals,
        conversionRate:
          wonDeals + lostDeals > 0 ? roundMoney((wonDeals / (wonDeals + lostDeals)) * 100) : 0,
        pipelineValue: roundMoney(totalPipeline),
        weightedPipeline: roundMoney(weightedPipeline),
        overdueActivities,
        todayActivities,
        pendingDocuments,
      },
      focusActivities: focusActivities.map((activity) => ({
        ...activity,
        type: fromPrismaActivityType(activity.type),
        status: fromPrismaActivityStatus(activity.status),
        lead: activity.lead
          ? {
              ...activity.lead,
              company: aliveOrNull(activity.lead.company),
              contact: aliveOrNull(activity.lead.contact),
              ...sanitizeLeadRelations(activity.lead),
              status: fromPrismaLeadStatus(activity.lead.status),
            }
          : null,
      })) as unknown as CrmOverviewData['focusActivities'],
      recentDeals: recentDeals.map((deal) => ({
        ...deal,
        company: aliveOrNull(deal.company),
        contact: aliveOrNull(deal.contact),
        ...sanitizeLeadRelations(deal),
        status: fromPrismaLeadStatus(deal.status),
      })) as unknown as CrmOverviewData['recentDeals'],
      stageCounts: stageCounts.map((row) => ({
        funnel: row.funnel as 'Lead' | 'Negocio',
        status: fromPrismaLeadStatus(row.status),
        count: (row._count as { _all?: number })._all ?? 0,
        amount: Math.max(0, (row._sum as { amount?: number | null }).amount ?? 0),
      })),
    };
  }

  async getPipelines(rawOrganizationId: string): Promise<CrmPipeline[]> {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
    await ensureDefaultPipelines(organizationId);
    const pipelines = await prisma.crmPipeline.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        stages: {
          orderBy: { sortOrder: 'asc' },
          include: { _count: { select: { leads: { where: { deletedAt: null } } } } },
  async getPipelines(organizationIdRaw: string): Promise<CrmPipeline[]> {
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
      // Pipeline soft-deleted não é listável/utilizável; contagem por etapa sem soft-deleted.
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          // Contagem só de leads da própria organização: lead estrangeiro apontando
          // para a etapa (dado inconsistente) inflava o contador do pipeline.
          include: {
            _count: { select: { leads: { where: { deletedAt: null, organizationId } } } },
          },
        },
      },
    });
    return pipelines as unknown as CrmPipeline[];
  }

  async getDeals(rawOrganizationId: string): Promise<unknown[]> {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
  async getDeals(organizationIdRaw: string): Promise<unknown[]> {
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
    // TAREFA-SANEAMENTO-018 (BT360-DT-0024): o try/catch→[] anterior era um fallback
    // enganoso — uma falha de banco/RLS virava "lista vazia" indistinguível de "sem
    // negócios", violando AGENTS.md §30/§32. O erro agora propaga; o controller mantém
    // o comportamento defensivo de resposta (200 + []) mas registra o erro no log.
    const deals = await prisma.lead.findMany({
      where: {
        organizationId,
        funnel: LeadFunnel.Negocio,
        deletedAt: null,
      },
      // MEL-16 follow-up (DEM-20261114-003): sem `dealItems` — é relação to-many e a listagem
      // baixava TODOS os itens de cada negócio da página (mesmo over-fetch corrigido em
      // companies na Onda 2). Nenhum consumidor de /api/crm/deals usa dealItems — existe
      // endpoint dedicado GET /api/crm/deals/:leadId/items para isso.
      include: {
        company: true,
        contact: true,
        pipelineStage: true,
      },
      // FIX-PIPELINES-10: DESC no Postgres é NULLS FIRST — deal sem probabilidade ia
      // para o topo do board/lista. Nulls por último + desempate determinístico por id.
      orderBy: [
        { probability: { sort: 'desc', nulls: 'last' } },
        { updatedAt: 'desc' },
        { id: 'asc' },
      ],
    });
    return deals.map((deal) => ({
      ...deal,
      company: aliveOrNull(deal.company),
      contact: aliveOrNull(deal.contact),
      ...sanitizeLeadRelations(deal),
      status: fromPrismaLeadStatus(deal.status),
    }));
  }

  // FIX-CRM-RECEITA-44: board/transição/conversão na mesma fronteira da
  // frente 43 — org/funil/pipeline/lead/etapa em variante de cópia casam a
  // forma limpa, só-invisível obrigatório falha explícito sem consultar,
  // pipeline soft-deleted não serve board/transição e empresa/contato
  // excluídos não vazam embutidos.
  async getBoardLeads(rawOrganizationId: string, funnelStr = 'Negocio', rawPipelineId?: string) {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
    const funnel = cleanCopyValue(funnelStr) === 'Lead' ? LeadFunnel.Lead : LeadFunnel.Negocio;
    const pipelineId = cleanCopyValue(rawPipelineId) || undefined;
  async getBoardLeads(organizationIdRaw: string, funnelRaw = 'Negocio', pipelineIdRaw?: string) {
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
    const funnelStr = cleanCopyText(funnelRaw);
    const pipelineId = cleanCopyText(pipelineIdRaw) || undefined;
    // FIX-PIPELINES-DEALS-20261215: funil inválido não pode virar "Negocio" em silêncio —
    // o board responderia 200 com o funil errado (falso sucesso).
    if (funnelStr !== 'Lead' && funnelStr !== 'Negocio') {
      throw new AppError(`Funil inválido: "${funnelStr}". Informe "Lead" ou "Negocio".`, 400);
    }
    const funnel = funnelStr === 'Lead' ? LeadFunnel.Lead : LeadFunnel.Negocio;
    const expectedEntity =
      funnel === LeadFunnel.Lead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio;
    await ensureDefaultPipelines(organizationId);

    let pipeline = pipelineId
      ? await prisma.crmPipeline.findFirst({
          where: { id: pipelineId, organizationId, deletedAt: null },
          include: { stages: { orderBy: { sortOrder: 'asc' } } },
          where: { id: pipelineId, organizationId, active: true, deletedAt: null },
          include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        })
      : null;

    // FIX-PIPELINES-48: pipeline legado com id na variante de cópia não
    // casava o lookup exato pelo id limpo — board explícito 404 falso.
    if (pipelineId && !pipeline) {
      const candidates = await prisma.crmPipeline.findMany({
        where: { organizationId, active: true, deletedAt: null },
        include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      pipeline = candidates.find((candidate) => cleanCopyText(candidate.id) === pipelineId) ?? null;
    }

    if (pipelineId && !pipeline) {
      // pipelineId explícito inexistente ou de outra organização: antes caía no pipeline
      // default e o kanban mostrava outro pipeline como se fosse o pedido (tenant/falso
      // sucesso). Sem pipelineId, o default continua sendo o comportamento esperado.
      throw new AppError('Pipeline não encontrado para esta organização.', 404);
    }
    if (pipeline && pipeline.entity !== expectedEntity) {
      throw new AppError(
        `Pipeline incompatível com o funil "${funnelStr}": o pipeline é do tipo "${pipeline.entity}".`,
        400,
      );
    }

    if (!pipeline) {
      pipeline = await prisma.crmPipeline.findFirst({
        where: {
          organizationId,
          entity: expectedEntity,
          isDefault: true,
          active: true,
          deletedAt: null,
        },
        include: { stages: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
    }

    // FIX-PIPELINES-48: lead legado com pipelineId na variante de cópia
    // sumia do board (filtro exato pelo id do pipeline). As grafias
    // distintas gravadas são levantadas por groupBy (só id, sem carregar
    // leads) e o filtro passa a casar todas as da mesma identidade.
    let pipelineIdFilter: string | { in: string[] } | undefined = pipeline?.id;
    if (pipeline) {
      const spellings = await prisma.lead.groupBy({
        where: { organizationId, funnel, deletedAt: null, pipelineId: { not: null } },
        by: ['pipelineId'],
      });
      const variants = [
        ...new Set(
          (spellings ?? [])
            .map((row) => row.pipelineId)
            .filter(
              (value): value is string =>
                !!value && cleanCopyText(value) === cleanCopyText(pipeline.id),
            ),
        ),
      ];
      if (variants.length > 1 || (variants.length === 1 && variants[0] !== pipeline.id)) {
        pipelineIdFilter = { in: variants };
      }
    }

    const leads = await prisma.lead.findMany({
      where: {
        organizationId,
        funnel,
        deletedAt: null,
        ...(pipeline ? { pipelineId: pipeline.id } : {}),
        ...(pipelineIdFilter ? { pipelineId: pipelineIdFilter } : {}),
      },
      // MEL-16 follow-up (DEM-20261114-003): sem `dealItems` — ver comentário em getDeals.
      include: { company: true, contact: true, pipelineStage: true },
      // FIX-PIPELINES-10: DESC no Postgres é NULLS FIRST — deal sem probabilidade ia
      // para o topo do board/lista. Nulls por último + desempate determinístico por id.
      orderBy: [
        { probability: { sort: 'desc', nulls: 'last' } },
        { updatedAt: 'desc' },
        { id: 'asc' },
      ],
    });

    return {
      stages: (pipeline?.stages ?? []).map((stage) => ({
        ...stage,
        leadStatus: stage.leadStatus ? fromPrismaLeadStatus(stage.leadStatus) : null,
      })),
      leads: leads.map((lead) => ({
        ...lead,
        company: aliveOrNull(lead.company),
        contact: aliveOrNull(lead.contact),
        ...sanitizeLeadRelations(lead),
        status: fromPrismaLeadStatus(lead.status),
      })),
    };
  }

  async updateLeadStage(
    rawOrganizationId: string,
    rawLeadId: string,
    rawStageId: string,
    expectedCloseDate?: Date | string | number,
    rawActorUserId?: string,
  ) {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
    const leadId = requireCleanId(rawLeadId, 'leadId');
    const stageId = requireCleanId(rawStageId, 'stageId');
    const actorUserId = cleanCopyValue(rawActorUserId) || undefined;
    const stage = await prisma.crmPipelineStage.findFirstOrThrow({
      where: { id: stageId, pipeline: { organizationId, deletedAt: null } },
      include: { pipeline: true },
    });
    organizationIdRaw: string,
    leadIdRaw: string,
    stageIdRaw: string,
    expectedCloseDateRaw?: Date | string | number,
    actorUserIdRaw?: string,
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
    const leadId = requireCopyText(leadIdRaw, 'leadId');
    const stageId = requireCopyText(stageIdRaw, 'stageId');
    const actorUserId = cleanCopyText(actorUserIdRaw) || undefined;
    const expectedCloseDate =
      typeof expectedCloseDateRaw === 'string'
        ? cleanCopyText(expectedCloseDateRaw) || undefined
        : expectedCloseDateRaw;
    // Etapa de pipeline inativo/soft-deleted não é destino válido de movimentação.
    // FIX-PIPELINES-48: etapa legada com id variante é a mesma etapa.
    const stage = await findStageByCleanId(organizationId, stageId);

    // Tenancy (handoff 01A→04, onda-paralela-8): valida existência e tenancy do lead ANTES de
    // invocar o gate CYC-007 — evita criar Note e DealClosureEvent órfãos para um leadId estrangeiro.
    // `deletedAt: null`: registro soft-deleted não pode mais mudar de etapa (mesmo filtro de
    // getDeals) — sem isso um lead excluído continuava mutável por este endpoint.
    // FIX-PIPELINES-48: lead legado com id variante é o mesmo registro;
    // escritas/históricos abaixo usam o id real gravado (previousLead.id).
    const previousLead = await findLeadByCleanId(organizationId, leadId);

    // POS3-42-STAGE-TRANSITIONS: o endpoint aceitava qualquer `stageId` da organização, sem
    // verificar se a etapa pertence ao funil do registro. Uma etapa do pipeline de Leads movia
    // um Negócio (funnel virava Lead — o negócio sumia de getDeals/forecast/openDeals mantendo
    // dados comerciais) e vice-versa (um Lead "virava" negócio silenciosamente, contornando
    // `convertLead`, que registra a timeline de conversão). `SmartProcess` não tem LeadFunnel
    // equivalente, então qualquer entidade diferente da esperada é rejeitada.
    const expectedEntity =
      previousLead.funnel === LeadFunnel.Lead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio;
    if (stage.pipeline.entity !== expectedEntity) {
      throw new AppError(
        `Transição de estágio inválida: a etapa "${stage.name}" pertence a um pipeline do tipo ` +
          `"${stage.pipeline.entity}", incompatível com o funil "${previousLead.funnel}" do registro.`,
        400,
      );
    }

    // Etapa sem `leadStatus` não define status/closedAt — mover o registro para ela deixaria
    // `status` (e closedAt, se já estava fechado) divergente da etapa exibida no board.
    if (!stage.leadStatus) {
      throw new AppError(
        `A etapa "${stage.name}" não possui status mapeado; a movimentação deixaria o status do registro divergente da etapa.`,
        400,
      );
    }

    // `expectedCloseDate` chega do body sem passar por schema de data (moveCrmRecordSchema só
    // declara stageId) — `new Date(lixo)` produz Invalid Date, que estourava 500 no Prisma.
    // Falha de entrada do cliente é 400, não erro de servidor.
    let expectedCloseAt: Date | undefined;
    if (expectedCloseDate) {
      expectedCloseAt =
        expectedCloseDate instanceof Date
          ? expectedCloseDate
          : new Date(
              typeof expectedCloseDate === 'string'
                ? cleanCopyValue(expectedCloseDate)
                : expectedCloseDate,
            );
      if (Number.isNaN(expectedCloseAt.getTime())) {
        throw new AppError('expectedCloseDate inválida: informe uma data válida.', 400);
      }
    }

    // FIX-PIPELINES-11: mover para a etapa em que o registro JÁ está (retry/double-click/
    // refetch) não é transição — antes sobrescrevia probabilidade customizada com a da
    // etapa, re-disparava o gate de fechamento em negócio já ganho e bumpava updatedAt.
    // Sem mudança de expectedCloseAt é no-op idempotente; com mudança, grava só a data.
    const expectedCloseChanged =
      expectedCloseAt !== undefined &&
      expectedCloseAt.getTime() !== (previousLead.expectedCloseAt?.getTime() ?? Number.NaN);
    // FIX-PIPELINES-47: pipelineStageId legado variante da mesma etapa é a mesma etapa.
    if (cleanCopyText(previousLead.pipelineStageId) === cleanCopyText(stage.id)) {
      if (!expectedCloseChanged) {
        const current = await prisma.lead.findFirstOrThrow({
          where: { id: previousLead.id, organizationId, deletedAt: null },
          include: { company: true, contact: true, pipelineStage: true, dealItems: true },
        });
        return { ...current, status: fromPrismaLeadStatus(current.status) };
      }
      // FIX-PIPELINES-16: a guarda otimista deste caminho também pode não encontrar a
      // linha (registro moveu de etapa/foi excluído entre a leitura e a escrita) — o
      // P2025 vazava como 500, diferente da transição normal abaixo, que devolve 409.
      let updated: Prisma.LeadGetPayload<{
        include: { company: true; contact: true; pipelineStage: true; dealItems: true };
      }>;
      try {
        updated = await prisma.lead.update({
          where: {
            id: previousLead.id,
            organizationId,
            deletedAt: null,
            pipelineStageId: previousLead.pipelineStageId,
          },
          data: { expectedCloseAt },
          include: { company: true, contact: true, pipelineStage: true, dealItems: true },
        });
      } catch (error) {
        if (isPrismaRecordNotFound(error)) {
          throw new AppError(
            'Conflito de concorrência: o registro mudou de etapa durante a movimentação. Recarregue o quadro e tente novamente.',
            409,
          );
        }
        throw error;
      }
      await recordLeadFieldChanges(
        organizationId,
        previousLead.id,
        { expectedCloseAt: previousLead.expectedCloseAt },
        { expectedCloseAt },
        { source: 'crm360', changedBy: actorUserId ?? null },
      );
      return { ...updated, status: fromPrismaLeadStatus(updated.status) };
    }

    // CYC-007 (onda 24): mover para uma etapa mapeada em "Negócios Ganhos" é o 3º caminho de
    // escrita real (junto com LeadUseCases.updateLeadStatus/updateLead) que precisa do gate de
    // fechamento determinístico — sem isto, o módulo CRM360 continuaria fechando negócios sem
    // nenhuma evidência, mesmo depois do gate ser conectado nos outros dois caminhos.
    // FIX-PIPELINES-36: etapa ganha por `isWon` com leadStatus remapeado para status aberto
    // (customização/importação) contornava o gate e ainda limpava o closedAt abaixo — o
    // fechamento seguia só o leadStatus, divergindo de PrismaLeadRepository, onde
    // isWon/isLost também fecham (stageIsClosing). Ganho é ganho pela flag ou pelo status.
    if (stage.isWon || stage.leadStatus === LeadStatus.Negocios_Ganhos) {
      if (!actorUserId)
        throw new AppError('Fechar um negócio exige um usuário autenticado identificado.', 401);
      await ensureManualDealClosureAllowed(prismaDealClosureGate, {
        organizationId,
        leadId: previousLead.id,
        actorUserId,
      });
    }

    const updateData: Prisma.LeadUpdateInput = {
      pipeline: { connect: { id: stage.pipelineId } },
      pipelineStage: { connect: { id: stage.id } },
      probability: stage.probability,
      funnel:
        stage.pipeline.entity === CrmPipelineEntity.Lead ? LeadFunnel.Lead : LeadFunnel.Negocio,
    };

    if (expectedCloseAt) updateData.expectedCloseAt = expectedCloseAt;

    if (stage.leadStatus) {
      updateData.status = stage.leadStatus;
      // FIX-PIPELINES-36: idem closedAt — etapa isWon/isLost fecha mesmo com
      // leadStatus aberto remapeado; sem isso o ganho/perdido sumia do mês e
      // um registro já fechado reabria em silêncio ao mover para ela.
      const stageIsClosing =
        stage.isWon || stage.isLost || CLOSED_DEAL_STATUSES.includes(stage.leadStatus);
      if (stageIsClosing && !previousLead.closedAt) {
        updateData.closedAt = new Date();
      } else if (!stageIsClosing) {
        updateData.closedAt = null;
      }
    }

    let updated: Prisma.LeadGetPayload<{
      include: { company: true; contact: true; pipelineStage: true; dealItems: true };
    }>;
    try {
      updated = await prisma.lead.update({
        // organizationId também no `where` (defesa-em-profundidade) + guarda otimista de
        // concorrência: a etapa anterior lida precisa continuar sendo a atual na escrita.
        where: {
          id: previousLead.id,
          organizationId,
          deletedAt: null,
          pipelineStageId: previousLead.pipelineStageId,
        },
        data: updateData,
        include: { company: true, contact: true, pipelineStage: true, dealItems: true },
      });
    } catch (error) {
      if (isPrismaRecordNotFound(error)) {
        throw new AppError(
          'Conflito de concorrência: o registro mudou de etapa durante a movimentação. Recarregue o quadro e tente novamente.',
          409,
        );
      }
      throw error;
    }

    if (cleanCopyText(previousLead.pipelineStageId) !== cleanCopyText(stage.id)) {
      await recordStageTransition(organizationId, previousLead.id, stage, stage.pipelineId);
    }
    if (expectedCloseChanged) {
      await recordLeadFieldChanges(
        organizationId,
        previousLead.id,
        { expectedCloseAt: previousLead.expectedCloseAt },
        { expectedCloseAt: expectedCloseAt },
        { source: 'crm360', changedBy: actorUserId ?? null },
      );
    }

    return {
      ...updated,
      company: aliveOrNull(updated.company),
      contact: aliveOrNull(updated.contact),
      status: fromPrismaLeadStatus(updated.status),
    };
  }

  async convertLead(rawOrganizationId: string, rawLeadId: string) {
    const organizationId = requireCleanOrganizationId(rawOrganizationId);
    const leadId = requireCleanId(rawLeadId, 'leadId');
  async convertLead(organizationIdRaw: string, leadIdRaw: string) {
    const organizationId = requireCopyText(organizationIdRaw, 'organizationId');
    const leadId = requireCopyText(leadIdRaw, 'leadId');
    const { dealPipeline } = await ensureDefaultPipelines(organizationId);
    // FIX-PIPELINES-17: `stages[0]` é ordem de exibição (sortOrder), não identidade da
    // etapa inicial — etapa customizada/importada com sortOrder menor (ou empatado e
    // id menor) virava o destino da conversão, inclusive etapa de fechamento
    // (Ganhos/Perdidos): lead convertido já fechado, sem gate CYC-007 e com
    // closedAt=null divergente do status. A etapa inicial é a padrão por código
    // (mesma precedência determinística do attach, FIX-PIPELINES-15); o
    // provisionamento garante que ela existe.
    // FIX-PIPELINES-47: código da etapa inicial gravado na variante é a mesma etapa.
    const stage = dealPipeline.stages.find(
      (candidate) => cleanCopyText(candidate.code) === DEAL_STAGES[0].code,
    );
    if (!stage) throw new Error('O funil de negócios não possui etapa inicial');

    // POS3-42-STAGE-TRANSITIONS: antes não havia nenhuma verificação do estado atual — chamar
    // convert num registro que JÁ é Negócio (ou soft-deleted) o resetava para a 1ª etapa do
    // funil, apagava closedAt e gravava uma 2ª timeline de "conversion" + LeadStageHistory
    // espúria. Conversão é uma transição de mão única Lead → Negócio.
    // FIX-PIPELINES-48: idem lead legado com id variante.
    const previousLead = await findLeadByCleanId(organizationId, leadId);
    if (previousLead.funnel !== LeadFunnel.Lead) {
      throw new AppError(
        'Apenas registros do funil de Leads podem ser convertidos em negócio.',
        409,
      );
    }
    // FIX-PIPELINES-13: lead já fechado (status de fechamento ou closedAt) convertido
    // em silêncio reabria o registro (closedAt=null, status inicial) apagando o
    // desfecho. Reabrir é decisão explícita anterior à conversão, não efeito colateral.
    if (previousLead.closedAt || CLOSED_DEAL_STATUSES.includes(previousLead.status)) {
      throw new AppError(
        'Lead já fechado não pode ser convertido; reabra o registro antes de converter.',
        409,
      );
    }
    // Etapa inicial sem leadStatus deixaria status divergente da etapa (mesma regra
    // de updateLeadStage) — o fallback silencioso mascarava pipeline mal configurado.
    if (!stage.leadStatus) {
      throw new AppError(
        `A etapa inicial "${stage.name}" não possui status mapeado; configure o pipeline de negócios antes de converter.`,
        400,
      );
    }
    // FIX-PIPELINES-17: etapa inicial remapeada para status de fechamento converteria
    // o lead já ganho/perdido, contornando o gate CYC-007 e gravando closedAt=null.
    // FIX-PIPELINES-36: idem etapa inicial isWon/isLost com leadStatus aberto.
    if (stage.isWon || stage.isLost || CLOSED_DEAL_STATUSES.includes(stage.leadStatus)) {
      throw new AppError(
        `A etapa inicial "${stage.name}" está mapeada para status de fechamento; configure o pipeline de negócios antes de converter.`,
        400,
      );
    }

    let updated: Prisma.LeadGetPayload<{
      include: { company: true; contact: true; pipeline: true; pipelineStage: true };
    }>;
    try {
      updated = await prisma.lead.update({
        // Guarda otimista: conversão concorrente (ou mudança de funil) entre a leitura e a
        // escrita não pode converter duas vezes nem resetar um negócio já convertido.
        where: { id: previousLead.id, organizationId, deletedAt: null, funnel: LeadFunnel.Lead },
        data: {
          funnel: LeadFunnel.Negocio,
          status: stage.leadStatus,
          pipelineId: dealPipeline.id,
          pipelineStageId: stage.id,
          // Probabilidade customizada do lead é preservada; só quem não tem recebe
          // a da etapa inicial (mesma regra do attach legado, FIX-PIPELINES-9).
          probability: previousLead.probability ?? stage.probability,
          closedAt: null,
          timeline: { create: { type: 'conversion', description: 'Lead convertido em negócio' } },
        },
        include: { company: true, contact: true, pipeline: true, pipelineStage: true },
      });
    } catch (error) {
      if (isPrismaRecordNotFound(error)) {
        throw new AppError(
          'Conflito de concorrência: o registro já foi convertido ou mudou durante a conversão. Recarregue e tente novamente.',
          409,
        );
      }
      throw error;
    }

    await recordStageTransition(organizationId, previousLead.id, stage, dealPipeline.id);

    return {
      ...updated,
      company: aliveOrNull(updated.company),
      contact: aliveOrNull(updated.contact),
      status: fromPrismaLeadStatus(updated.status),
    };
  }

  // ── Delegação: produtos & itens de negócio → PrismaCrmDealItemsRepository ──

  listProducts(organizationId: string, search?: string): Promise<CrmProduct[]> {
    return this.dealItems.listProducts(organizationId, search);
  }

  createProduct(organizationId: string, data: CrmProductInput): Promise<CrmProduct> {
    return this.dealItems.createProduct(organizationId, data);
  }

  getDealItems(organizationId: string, leadId: string): Promise<CrmDealItem[]> {
    return this.dealItems.getDealItems(organizationId, leadId);
  }

  addDealItem(
    organizationId: string,
    leadId: string,
    input: CrmDealItemInput,
    actorUserId?: string,
  ): Promise<CrmDealItem> {
    return this.dealItems.addDealItem(organizationId, leadId, input, actorUserId);
  }

  removeDealItem(organizationId: string, leadId: string, itemId: string): Promise<void> {
    return this.dealItems.removeDealItem(organizationId, leadId, itemId);
  }

  // ── Delegação: documentos comerciais → PrismaCrmDocumentRepository ──

  listDocuments(organizationId: string, leadId?: string): Promise<CrmCommercialDocument[]> {
    return this.documents.listDocuments(organizationId, leadId);
  }

  createDocument(
    organizationId: string,
    input: CrmDocumentInput,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    return this.documents.createDocument(organizationId, input, actorUserId);
  }

  updateDocumentContent(
    organizationId: string,
    documentId: string,
    input: CrmDocumentUpdateInput,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    return this.documents.updateDocumentContent(organizationId, documentId, input, actorUserId);
  }

  listDocumentVersions(
    organizationId: string,
    documentId: string,
  ): Promise<CrmCommercialDocumentVersionDTO[]> {
    return this.documents.listDocumentVersions(organizationId, documentId);
  }

  updateDocumentStatus(
    organizationId: string,
    documentId: string,
    status: string,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    return this.documents.updateDocumentStatus(organizationId, documentId, status, actorUserId);
  }

  reconcileFaturaStripePayment(
    organizationId: string,
    documentId: string,
    connectionId: string,
    paymentIntentId: string,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    return this.documents.reconcileFaturaStripePayment(
      organizationId,
      documentId,
      connectionId,
      paymentIntentId,
      actorUserId,
    );
  }

  recordDocumentView(publicToken: string): Promise<CrmPublicDocumentView | null> {
    return this.documents.recordDocumentView(publicToken);
  }

  requestDocumentSignature(
    organizationId: string,
    documentId: string,
    actorUserId: string | undefined,
    input: CrmDocumentSignatureRequestInput,
  ): Promise<{ id: string; providerRequestId: string }> {
    return this.documents.requestDocumentSignature(organizationId, documentId, actorUserId, input);
  }
}

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LeadFunnel, LeadStatus } from '@prisma/client';
import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';
import {
  PrismaCrm360Repository,
  ensureDefaultPipelines,
} from '../../src/features/crm360/infra/PrismaCrm360Repository';
import { StripeChargeAdapter } from '../../src/features/integrations/stripe/infra/StripeChargeAdapter';
import { AppError } from '../../src/shared/middlewares/errorHandler';

/**
 * POS3-04-ENV-IT / handoff 42→04 — cobertura de INTEGRAÇÃO (Postgres real) das transições de
 * estágio do CRM360 (`PrismaCrm360Repository.updateLeadStage` / `convertLead`), complementar aos
 * unitários com mocks do Agente 42 (`agente/42-stage-transitions-s40`).
 *
 * CONTRATO under test (pós-merge de `agente/42-stage-transitions-s40`, commit 6069e6ae3):
 *  1. PUT /records/:id/stage com stageId de pipeline de entidade incompatível → AppError 400
 *     (antes o `funnel` do registro era reescrito silenciosamente — negócio sumia do forecast).
 *  2. Etapa sem `leadStatus` mapeado → AppError 400 (status/closedAt divergiriam da etapa).
 *  3. `expectedCloseDate` inválida → AppError 400 (antes Invalid Date estourava 500 no Prisma).
 *  4. Registro soft-deleted não é mutável por updateLeadStage/convertLead.
 *  5. `convertLead` é mão única Lead → Negócio: registro já em Negócio → AppError 409, sem
 *     reset de etapa/closedAt e sem 2ª timeline "conversion" espúria.
 *  6. Regressão positiva: mover negócio dentro do funil Negócios grava status/probability/
 *     closedAt coerentes + LeadStageHistory; reabrir negócio fechado limpa closedAt;
 *     expectedCloseDate válida grava LeadFieldChange (source "crm360").
 *
 * DEPENDÊNCIA: estes testes assertam o comportamento corrigido pelo Agente 42 — na base
 * 1e1ecb76b (sem 6069e6ae3) os casos 1–5 FALHAM por design (são a prova de regressão).
 * Rodar somente depois do merge de `agente/42-stage-transitions-s40` na linha de integração.
 *
 * Infra: requer Postgres :5434 + Redis :6379 (ver `.agents/runs/pos3-04-env-it.md` — runbook
 * `pos3_04_` com `TEST_DATABASE_URL`/`DATABASE_URL` dedicados e
 * `scripts/test/prepare-integration-env.js`).
 */

const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ORG = `test-crm360-stages-${RUN_ID}`;

const withRlsBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);
const asOrg = <T>(organizationId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId: organizationId }, fn);

const crm360Repository = new PrismaCrm360Repository(new StripeChargeAdapter());
const USER_ID = `user-${RUN_ID}`;

type Stage = {
  id: string;
  name: string;
  code: string;
  leadStatus: LeadStatus | null;
  probability: number;
};

let leadPipelineStages: Stage[];
let dealPipelineStages: Stage[];
let dealPipelineId: string;

function stageByCode(stages: Stage[], code: string): Stage {
  const stage = stages.find((s) => s.code === code);
  if (!stage) throw new Error(`Estágio default "${code}" não encontrado no pipeline semeado.`);
  return stage;
}

async function seedRecord(funnel: LeadFunnel, status: LeadStatus) {
  return asOrg(ORG, async () => {
    const company = await prisma.company.create({
      data: { legalName: 'Empresa Transição', tradeName: 'Empresa Transição', organizationId: ORG },
    });
    const contact = await prisma.contact.create({
      data: { name: 'Contato Transição', companyId: company.id, organizationId: ORG },
    });
    return prisma.lead.create({
      data: {
        companyId: company.id,
        contactId: contact.id,
        organizationId: ORG,
        funnel,
        status,
        amount: funnel === LeadFunnel.Negocio ? 12500 : null,
      },
    });
  });
}

async function expectAppError(promise: Promise<unknown>, statusCode: number) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(statusCode);
    return;
  }
  throw new Error(`Esperava AppError ${statusCode}, mas a chamada resolveu com sucesso.`);
}

beforeAll(async () => {
  await withRlsBypass(() =>
    prisma.organization.create({ data: { id: ORG, name: 'Test Org (crm360 stage transitions)' } }),
  );
  // Provisiona os dois funis default (Lead/Negócio) — mesmo caminho de produção
  // (ensureDefaultPipelines é chamado por getPipelines/getBoardLeads/convertLead).
  const { leadPipeline, dealPipeline } = await asOrg(ORG, () =>
    ensureDefaultPipelines(ORG),
  );
  leadPipelineStages = leadPipeline.stages as Stage[];
  dealPipelineStages = dealPipeline.stages as Stage[];
  dealPipelineId = dealPipeline.id;
});

afterEach(async () => {
  await withRlsBypass(async () => {
    // TimelineEvent.lead tem onDelete: Restrict — precisa sair antes do Lead.
    await prisma.timelineEvent.deleteMany({ where: { lead: { organizationId: ORG } } });
    await prisma.leadFieldChange.deleteMany({ where: { organizationId: ORG } });
    await prisma.leadStageHistory.deleteMany({ where: { organizationId: ORG } });
    await prisma.dealClosureEvent.deleteMany({ where: { organizationId: ORG } });
    await prisma.note.deleteMany({ where: { lead: { organizationId: ORG } } });
    await prisma.lead.deleteMany({ where: { organizationId: ORG } });
    await prisma.contact.deleteMany({ where: { organizationId: ORG } });
    await prisma.company.deleteMany({ where: { organizationId: ORG } });
    // Etapas customizadas criadas pelo teste (code prefixado) — os funis default ficam
    // (são provisionados por ensureDefaultPipelines e compartilhados entre os testes do arquivo).
    await prisma.crmPipelineStage.deleteMany({
      where: { code: { startsWith: 'custom-' }, pipeline: { organizationId: ORG } },
    });
  });
});

afterAll(async () => {
  await withRlsBypass(() => prisma.organization.deleteMany({ where: { id: ORG } }));
});

describe('POS3-04 — updateLeadStage: transições válidas dentro do mesmo funil', () => {
  it('move um Lead dentro do Funil de Leads gravando status, probabilidade, etapa e LeadStageHistory', async () => {
    const stage = stageByCode(leadPipelineStages, 'reuniao-agendada');
    const lead = await seedRecord(LeadFunnel.Lead, LeadStatus.Lead_Recebido);

    const updated = (await asOrg(ORG, () =>
      crm360Repository.updateLeadStage(ORG, lead.id, stage.id, undefined, USER_ID),
    )) as { status: string; probability: number | null; pipelineStageId: string };

    expect(updated.status).toBe('Reunião Agendada');
    expect(updated.probability).toBe(stage.probability);
    expect(updated.pipelineStageId).toBe(stage.id);

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(persisted.funnel).toBe(LeadFunnel.Lead);
    expect(persisted.pipelineStageId).toBe(stage.id);

    const history = await asOrg(ORG, () =>
      prisma.leadStageHistory.findMany({
        where: { organizationId: ORG, leadId: lead.id },
        orderBy: { enteredAt: 'asc' },
      }),
    );
    // 1ª transição registrada (o lead nasceu sem etapa — pipelineStageId null).
    expect(history).toHaveLength(1);
    expect(history[0].stageId).toBe(stage.id);
    expect(history[0].stageName).toBe(stage.name);
    expect(history[0].exitedAt).toBeNull();
  });

  it('move um Negócio dentro do Funil de Negócios: fecha com closedAt e reabre limpando closedAt', async () => {
    const perdido = stageByCode(dealPipelineStages, 'perdido');
    const proposta = stageByCode(dealPipelineStages, 'proposta-enviada');
    const lead = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);

    // Fecha o negócio ("Negócios Perdidos" está em LEAD_CLOSING_STATUSES — não passa pelo
    // gate CYC-007, que só vigora para "Negócios Ganhos").
    await asOrg(ORG, () =>
      crm360Repository.updateLeadStage(ORG, lead.id, perdido.id, undefined, USER_ID),
    );
    const closed = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(closed.status).toBe(LeadStatus.Negocios_Perdidos);
    expect(closed.closedAt).not.toBeNull();

    // Reabre: etapa aberta deve limpar closedAt e restaurar status/probabilidade da etapa.
    const reopened = (await asOrg(ORG, () =>
      crm360Repository.updateLeadStage(ORG, lead.id, proposta.id, undefined, USER_ID),
    )) as { status: string; closedAt: Date | null; probability: number | null };

    expect(reopened.status).toBe('Proposta Enviada');
    expect(reopened.probability).toBe(proposta.probability);
    expect(reopened.closedAt).toBeNull();

    const history = await asOrg(ORG, () =>
      prisma.leadStageHistory.findMany({
        where: { organizationId: ORG, leadId: lead.id },
        orderBy: { enteredAt: 'asc' },
      }),
    );
    expect(history).toHaveLength(2);
    // A 1ª entrada foi encerrada quando o registro saiu dela.
    expect(history[0].exitedAt).not.toBeNull();
    expect(history[1].exitedAt).toBeNull();
  });

  it('grava expectedCloseAt e LeadFieldChange quando expectedCloseDate válida é informada', async () => {
    const stage = stageByCode(dealPipelineStages, 'call-visita');
    const lead = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);
    const expected = new Date('2027-03-15T12:00:00.000Z');

    await asOrg(ORG, () =>
      crm360Repository.updateLeadStage(ORG, lead.id, stage.id, expected, USER_ID),
    );

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(persisted.expectedCloseAt?.toISOString()).toBe(expected.toISOString());

    const changes = await asOrg(ORG, () =>
      prisma.leadFieldChange.findMany({
        where: { organizationId: ORG, leadId: lead.id, field: 'expectedCloseAt' },
      }),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].source).toBe('crm360');
    expect(changes[0].newValue).toBe(expected.toISOString());
  });
});

describe('POS3-04 — updateLeadStage: rejeições do contrato 42→04', () => {
  it('rejeita stageId de pipeline Lead em registro Negócio (cross-funnel) com 400 e não altera o registro', async () => {
    const leadStage = stageByCode(leadPipelineStages, 'reuniao-agendada');
    const deal = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);

    await expectAppError(
      asOrg(ORG, () =>
        crm360Repository.updateLeadStage(ORG, deal.id, leadStage.id, undefined, USER_ID),
      ),
      400,
    );

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: deal.id } }),
    );
    // O bug original regravava funnel=Lead e o negócio sumia de getDeals/forecast.
    expect(persisted.funnel).toBe(LeadFunnel.Negocio);
    expect(persisted.status).toBe(LeadStatus.Nova_Oportunidade);
    expect(persisted.pipelineStageId).not.toBe(leadStage.id);
  });

  it('rejeita stageId de pipeline Negócio em registro Lead (cross-funnel inverso) com 400', async () => {
    const dealStage = stageByCode(dealPipelineStages, 'proposta-enviada');
    const lead = await seedRecord(LeadFunnel.Lead, LeadStatus.Lead_Recebido);

    await expectAppError(
      asOrg(ORG, () =>
        crm360Repository.updateLeadStage(ORG, lead.id, dealStage.id, undefined, USER_ID),
      ),
      400,
    );

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    // Sem o guard, o Lead "virava" negócio silenciosamente, contornando convertLead
    // (sem timeline de conversão e sem as guardas daquele caminho).
    expect(persisted.funnel).toBe(LeadFunnel.Lead);
    expect(persisted.status).toBe(LeadStatus.Lead_Recebido);
  });

  it('rejeita etapa sem leadStatus mapeado com 400 (status divergiria da etapa no board)', async () => {
    const deal = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);
    const customStage = await asOrg(ORG, () =>
      prisma.crmPipelineStage.create({
        data: {
          name: 'Custom Sem Status',
          code: `custom-sem-status-${RUN_ID}`,
          probability: 33,
          leadStatus: null,
          pipelineId: dealPipelineId,
        },
      }),
    );

    await expectAppError(
      asOrg(ORG, () =>
        crm360Repository.updateLeadStage(ORG, deal.id, customStage.id, undefined, USER_ID),
      ),
      400,
    );

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: deal.id } }),
    );
    expect(persisted.pipelineStageId).not.toBe(customStage.id);
    expect(persisted.status).toBe(LeadStatus.Nova_Oportunidade);
  });

  it('rejeita expectedCloseDate inválida com 400 (antes Invalid Date → 500 no Prisma)', async () => {
    const stage = stageByCode(dealPipelineStages, 'proposta-enviada');
    const deal = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);

    // `new Date('lixo')` = Invalid Date — mesmo caminho do controller
    // (`new Date(req.body.expectedCloseDate)`), que entrega um Date inválido ao use-case.
    await expectAppError(
      asOrg(ORG, () =>
        crm360Repository.updateLeadStage(
          ORG,
          deal.id,
          stage.id,
          new Date('data-invalida'),
          USER_ID,
        ),
      ),
      400,
    );

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: deal.id } }),
    );
    expect(persisted.pipelineStageId).not.toBe(stage.id);
    expect(persisted.expectedCloseAt).toBeNull();
  });

  it('não move registro soft-deleted (deletedAt preenchido) — findFirstOrThrow falha', async () => {
    const stage = stageByCode(leadPipelineStages, 'reuniao-agendada');
    const lead = await seedRecord(LeadFunnel.Lead, LeadStatus.Lead_Recebido);
    await asOrg(ORG, () =>
      prisma.lead.update({
        where: { id: lead.id },
        data: { deletedAt: new Date(), deletedBy: USER_ID, deleteReason: 'teste soft-delete' },
      }),
    );

    // Pós-fix: findFirstOrThrow com deletedAt:null lança Prisma P2025 (não AppError) —
    // o contrato é "rejeita e não muta", não o tipo exato do erro.
    await expect(
      asOrg(ORG, () =>
        crm360Repository.updateLeadStage(ORG, lead.id, stage.id, undefined, USER_ID),
      ),
    ).rejects.toThrow();

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(persisted.pipelineStageId).not.toBe(stage.id);
    expect(persisted.status).toBe(LeadStatus.Lead_Recebido);
  });
});

describe('POS3-04 — convertLead: conversão de mão única Lead → Negócio', () => {
  it('converte Lead em Negócio: funnel, etapa inicial, timeline conversion e LeadStageHistory', async () => {
    const lead = await seedRecord(LeadFunnel.Lead, LeadStatus.Reuniao_Agendada);

    const converted = (await asOrg(ORG, () =>
      crm360Repository.convertLead(ORG, lead.id),
    )) as { funnel: LeadFunnel; status: string; pipelineId: string | null };

    expect(converted.funnel).toBe(LeadFunnel.Negocio);
    expect(converted.status).toBe('Nova Oportunidade');
    expect(converted.pipelineId).toBe(dealPipelineId);

    const timeline = await asOrg(ORG, () =>
      prisma.timelineEvent.findMany({ where: { leadId: lead.id, type: 'conversion' } }),
    );
    expect(timeline).toHaveLength(1);
    expect(timeline[0].description).toBe('Lead convertido em negócio');

    const history = await asOrg(ORG, () =>
      prisma.leadStageHistory.findMany({ where: { organizationId: ORG, leadId: lead.id } }),
    );
    expect(history).toHaveLength(1);
    expect(history[0].pipelineId).toBe(dealPipelineId);
  });

  it('rejeita convertLead em registro já Negócio com 409, sem reset de etapa/closedAt nem timeline espúria', async () => {
    const perdido = stageByCode(dealPipelineStages, 'perdido');
    const lead = await seedRecord(LeadFunnel.Negocio, LeadStatus.Nova_Oportunidade);
    // Leva o negócio a um estado "sujo" (fechado + etapa tardia) para provar que o 409
    // acontece ANTES de qualquer escrita — antes do fix, convert resetava tudo isso.
    await asOrg(ORG, () =>
      crm360Repository.updateLeadStage(ORG, lead.id, perdido.id, undefined, USER_ID),
    );

    await expectAppError(asOrg(ORG, () => crm360Repository.convertLead(ORG, lead.id)), 409);

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(persisted.funnel).toBe(LeadFunnel.Negocio);
    expect(persisted.status).toBe(LeadStatus.Negocios_Perdidos);
    expect(persisted.closedAt).not.toBeNull();
    expect(persisted.pipelineStageId).toBe(perdido.id);

    const timeline = await asOrg(ORG, () =>
      prisma.timelineEvent.findMany({ where: { leadId: lead.id, type: 'conversion' } }),
    );
    expect(timeline).toHaveLength(0);
  });

  it('rejeita convertLead em registro soft-deleted', async () => {
    const lead = await seedRecord(LeadFunnel.Lead, LeadStatus.Lead_Recebido);
    await asOrg(ORG, () =>
      prisma.lead.update({
        where: { id: lead.id },
        data: { deletedAt: new Date(), deletedBy: USER_ID, deleteReason: 'teste soft-delete' },
      }),
    );

    await expect(
      asOrg(ORG, () => crm360Repository.convertLead(ORG, lead.id)),
    ).rejects.toThrow();

    const persisted = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(persisted.funnel).toBe(LeadFunnel.Lead);
  });
});

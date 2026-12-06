import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';
import { domainEventMesh } from '../../src/lib/queue/domainEventMesh.service';
import { processQueuedWebhookEvent } from '../../src/features/integrations/bitrix/bitrix.webhook';

/**
 * ONDA-034 (T06) — prova, contra Postgres real e um portal Bitrix24 falso em HTTP local, o
 * consumidor da fila `bitrix-webhook-inbound` (`processQueuedWebhookEvent` → `processEvent` em
 * src/features/integrations/bitrix/bitrix.webhook.ts). Até aqui a única cobertura deste fluxo
 * era unitária com Prisma inteiro mockado
 * (src/features/integrations/bitrix/__tests__/bitrix.webhook.test.ts): nada provava que um job
 * enfileirado de fato recarrega a conexão, respeita RLS por tenant, busca o lead por
 * bitrixLeadId, chama o portal (crm.lead.get + crm.lead.fields), aplica o de-para de campos
 * (BITRIX_FIELD_MAP) e grava BitrixSyncLog + eventos no domainEventMesh.
 *
 * Única fronteira externa simulada: o portal Bitrix24 em si — um servidor HTTP real em
 * 127.0.0.1 (safeFetch/urlGuard permite http loopback fora de produção, ver
 * src/shared/security/urlGuard.ts). Todo o resto é código de produção sem mock: Prisma+RLS,
 * cifra transparente de webhookUrl, customFields, metrics e domainEventMesh (outbox em
 * memória neste ambiente — DOMAIN_EVENT_OUTBOX não é 'prisma' em .env.test — então a prova de
 * publicação usa domainEventMesh.getOutbox(), não a tabela DomainEventOutbox).
 */

const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ORG = `test-bitrix-webhook-${RUN_ID}`;
// Lead é auditável: deleteMany vira soft delete (deletedAt) e o índice único
// Lead_organizationId_bitrixLeadId_key continua enxergando a linha. Por isso o id Bitrix é único por teste.
let BITRIX_LEAD_ID = '424242';
let leadSeq = 0;

const withRlsBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);
const asOrg = <T>(organizationId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId: organizationId }, fn);

// ── Portal Bitrix falso ──────────────────────────────────────────────────────
// Responde POST /{method}.json como o webhook de entrada do Bitrix24 faz. `failGet` faz
// crm.lead.get responder HTTP 400 (erro definitivo — sem retry, ver client.ts).

interface RecordedCall {
  method: string;
  body: Record<string, unknown>;
}

const bitrixCalls: RecordedCall[] = [];
let failLeadGet = false;

const LEAD_FIELDS_RESULT: Record<string, unknown> = {
  // Só os campos enumeration usados no fixture precisam de `items` — string/double passam
  // direto (ver fetchEnumMaps/applyInboundCustomFields em service/customFields.ts).
  UF_CRM_1770055709670: {
    type: 'enumeration',
    items: [
      { ID: '10', VALUE: 'Follow-up' },
      { ID: '20', VALUE: 'Reunião Agendada' },
    ],
  },
  UF_CRM_1785162221346: {
    type: 'enumeration',
    items: [
      { ID: '1', VALUE: 'Quente' },
      { ID: '2', VALUE: 'Morno' },
      { ID: '3', VALUE: 'Frio' },
    ],
  },
  UF_CRM_1770145921858: {
    type: 'enumeration',
    items: [{ ID: '5', VALUE: 'Carga Fracionada' }],
  },
};

const LEAD_GET_RESULT: Record<string, unknown> = {
  ID: BITRIX_LEAD_ID,
  TITLE: 'Transportadora Alfa',
  STATUS_ID: 'CONVERTED',
  // Enum por ID → traduzido via crm.lead.fields (itens acima).
  UF_CRM_1770055709670: '20', // cadenceStage → 'Reunião Agendada'
  UF_CRM_1785162221346: '1', // temperature → 'Quente'
  UF_CRM_1770145921858: '5', // qualification.segmentoOperacao → 'Carga Fracionada'
  // Double → qualification.frotaAgregados = 12 (não precisa de items).
  UF_CRM_1770148150760: '12',
  // String → contact.role (não precisa de items).
  UF_CRM_1770152565002: 'Diretor Comercial',
};

let bitrixServer: Server;
let bitrixWebhookUrl: string;

beforeAll(async () => {
  bitrixServer = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const method = (req.url ?? '').replace(/^\//, '').replace(/\.json$/, '');
      let body: Record<string, unknown> = {};
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        /* corpo inválido — o Bitrix sempre manda JSON; tratado como {} */
      }
      bitrixCalls.push({ method, body });

      res.setHeader('Content-Type', 'application/json');
      if (method === 'crm.lead.get' && failLeadGet) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'INVALID_ARGUMENT', error_description: 'id inválido' }));
        return;
      }
      if (method === 'crm.lead.get') {
        res.end(JSON.stringify({ result: LEAD_GET_RESULT }));
        return;
      }
      if (method === 'crm.lead.fields') {
        res.end(JSON.stringify({ result: LEAD_FIELDS_RESULT }));
        return;
      }
      // Qualquer outro método responde vazio com sucesso — não deve ser chamado neste fluxo.
      res.end(JSON.stringify({ result: {} }));
    });
  });
  await new Promise<void>((resolve) => bitrixServer.listen(0, '127.0.0.1', resolve));
  const { port } = bitrixServer.address() as AddressInfo;
  bitrixWebhookUrl = `http://127.0.0.1:${port}/`;

  await withRlsBypass(async () => {
    await prisma.organization.create({
      data: { id: ORG, name: 'Test Org (Bitrix webhook inbound)' },
    });
    await prisma.bitrixConnection.create({
      data: {
        organizationId: ORG,
        label: 'Bitrix Mock IN',
        webhookUrl: bitrixWebhookUrl,
        webhookSecret: 'segredo-webhook-teste',
        inboundEventsEnabled: true,
      },
    });
  });
});

afterAll(async () => {
  await asOrg(ORG, async () => {
    await prisma.bitrixSyncLog.deleteMany({ where: { organizationId: ORG } });
    await prisma.lead.deleteMany({ where: { organizationId: ORG } });
    await prisma.contact.deleteMany({ where: { organizationId: ORG } });
    await prisma.company.deleteMany({ where: { organizationId: ORG } });
    await prisma.bitrixConnection.deleteMany({ where: { organizationId: ORG } });
  });
  await withRlsBypass(() => prisma.organization.delete({ where: { id: ORG } }));
  await new Promise<void>((resolve) => bitrixServer.close(() => resolve()));
});

beforeEach(() => {
  leadSeq += 1;
  BITRIX_LEAD_ID = String(424242 + leadSeq);
  LEAD_GET_RESULT.ID = BITRIX_LEAD_ID;
});

afterEach(async () => {
  bitrixCalls.length = 0;
  failLeadGet = false;
  domainEventMesh.clearProcessedEvents();
  // Leituras/escritas de dados de tenant rodam sob o tenantId real (não bypassRls): Company,
  // Contact, Activity etc. NÃO estão no allowlist de bypass (BYPASS_RLS_ALLOWED_MODELS,
  // src/lib/prisma.ts) — um deleteMany/update sob bypass afetaria 0 linhas silenciosamente.
  // Lead/BitrixSyncLog/BitrixConnection também são mais fiéis à RLS real neste contexto.
  await asOrg(ORG, async () => {
    await prisma.bitrixSyncLog.deleteMany({ where: { organizationId: ORG } });
    await prisma.lead.deleteMany({ where: { organizationId: ORG } });
    await prisma.contact.deleteMany({ where: { organizationId: ORG } });
    await prisma.company.deleteMany({ where: { organizationId: ORG } });
    // A BitrixConnection é criada uma vez no beforeAll: restaura o estado que um teste possa ter
    // alterado (ex.: inboundEventsEnabled=false), senão o vazamento mascara os testes seguintes.
    await prisma.bitrixConnection.updateMany({
      where: { organizationId: ORG },
      data: { inboundEventsEnabled: true },
    });
  });
});

async function seedImportedLead(organizationId = ORG) {
  return asOrg(organizationId, async () => {
    const company = await prisma.company.create({
      data: {
        organizationId,
        legalName: 'Transportadora Alfa LTDA',
        tradeName: 'Alfa Transportes',
      },
    });
    const contact = await prisma.contact.create({
      data: { organizationId, name: 'Carlos Diretor', companyId: company.id },
    });
    return prisma.lead.create({
      data: {
        organizationId,
        title: 'Transportadora Alfa',
        status: 'Lead_Recebido',
        source: 'Importação Bitrix',
        companyId: company.id,
        contactId: contact.id,
        bitrixLeadId: BITRIX_LEAD_ID,
        qualification: {},
      },
      include: { contact: true },
    });
  });
}

async function connectionIdOf(organizationId = ORG): Promise<string> {
  const conn = await asOrg(organizationId, () =>
    prisma.bitrixConnection.findFirstOrThrow({
      where: { organizationId },
      select: { id: true },
    }),
  );
  return conn.id;
}

function jobData(overrides: Partial<Parameters<typeof processQueuedWebhookEvent>[0]> = {}) {
  return {
    organizationId: ORG,
    connectionId: '',
    eventType: 'ONCRMLEADUPDATE',
    bitrixRecordId: BITRIX_LEAD_ID,
    deliveryFingerprint: `fp-${RUN_ID}-${Math.random().toString(36).slice(2, 8)}`,
    ...overrides,
  };
}

describe('bitrix-webhook-inbound — consumidor da fila contra Postgres real', () => {
  it('ONCRMLEADUPDATE de lead já importado atualiza Lead/Contact, grava BitrixSyncLog e publica no mesh', async () => {
    const lead = await seedImportedLead();
    const connectionId = await connectionIdOf();

    await processQueuedWebhookEvent(
      jobData({ connectionId, deliveryFingerprint: `fp-ok-${RUN_ID}` }),
    );

    // O portal foi consultado de verdade: crm.lead.fields (de-para de enums) + crm.lead.get.
    const methods = bitrixCalls.map((c) => c.method).sort();
    expect(methods).toEqual(['crm.lead.fields', 'crm.lead.get']);
    expect(bitrixCalls.find((c) => c.method === 'crm.lead.get')?.body).toEqual({
      id: BITRIX_LEAD_ID,
    });

    // Leitura sob o tenant (não bypass): Contact não é allowlist de bypass — include sob
    // bypassRls devolveria contact=null mesmo com a linha existindo.
    const updated = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({
        where: { id: lead.id },
        include: { contact: true },
      }),
    );
    expect(updated.bitrixStageLabel).toBe('CONVERTED');
    expect(updated.cadenceStage).toBe('Reunião Agendada');
    expect(updated.temperature).toBe('Quente');
    expect(updated.qualification).toMatchObject({
      segmentoOperacao: 'Carga Fracionada',
      frotaAgregados: 12,
    });
    expect(updated.contact?.role).toBe('Diretor Comercial');

    const syncLog = await asOrg(ORG, () =>
      prisma.bitrixSyncLog.findFirstOrThrow({
        where: { organizationId: ORG, direction: 'inbound' },
      }),
    );
    expect(syncLog).toMatchObject({
      connectionId,
      entityType: 'lead',
      leadId: lead.id,
      bitrixRecordId: BITRIX_LEAD_ID,
      status: 'success',
    });

    const published = domainEventMesh
      .getOutbox()
      .filter((r) => r.organizationId === ORG)
      .map((r) => r.eventType);
    expect(published).toContain('BITRIX_WEBHOOK_RECEIVED');
    expect(published).toContain('ENGAGEMENT_SIGNAL_RECEIVED');
  });

  it('evento para bitrixRecordId desconhecido é registrado como skipped sem chamar o portal nem tocar leads', async () => {
    await seedImportedLead();
    const connectionId = await connectionIdOf();

    await processQueuedWebhookEvent(
      jobData({ connectionId, bitrixRecordId: '999999-desconhecido' }),
    );

    // Nem crm.lead.fields nem crm.lead.get — o skip acontece antes de qualquer chamada HTTP.
    expect(bitrixCalls).toHaveLength(0);

    const syncLog = await asOrg(ORG, () =>
      prisma.bitrixSyncLog.findFirstOrThrow({
        where: { organizationId: ORG, direction: 'inbound' },
      }),
    );
    expect(syncLog.status).toBe('skipped');
    expect(syncLog.leadId).toBeNull();
    expect(syncLog.bitrixRecordId).toBe('999999-desconhecido');
  });

  it('conexão com inboundEventsEnabled=false é ignorada pelo consumer (nenhuma chamada HTTP, nenhum sync log)', async () => {
    await seedImportedLead();
    const connectionId = await connectionIdOf();
    await asOrg(ORG, () =>
      prisma.bitrixConnection.update({
        where: { id: connectionId },
        data: { inboundEventsEnabled: false },
      }),
    );

    await processQueuedWebhookEvent(jobData({ connectionId }));

    expect(bitrixCalls).toHaveLength(0);
    const logs = await asOrg(ORG, () =>
      prisma.bitrixSyncLog.count({ where: { organizationId: ORG } }),
    );
    expect(logs).toBe(0);
  });

  it('job com organizationId divergente da conexão é descartado (guarda de tenant do consumer)', async () => {
    await seedImportedLead();
    const connectionId = await connectionIdOf();

    await processQueuedWebhookEvent(
      jobData({ connectionId, organizationId: 'org-intrusa' }),
    );

    expect(bitrixCalls).toHaveLength(0);
    const logs = await asOrg(ORG, () =>
      prisma.bitrixSyncLog.count({ where: { organizationId: ORG } }),
    );
    expect(logs).toBe(0);
  });

  it('falha definitiva do portal (HTTP 400) grava BitrixSyncLog failed e propaga o erro', async () => {
    const lead = await seedImportedLead();
    const connectionId = await connectionIdOf();
    failLeadGet = true;

    await expect(
      processQueuedWebhookEvent(jobData({ connectionId })),
    ).rejects.toThrow();

    const syncLog = await asOrg(ORG, () =>
      prisma.bitrixSyncLog.findFirstOrThrow({
        where: { organizationId: ORG, direction: 'inbound' },
      }),
    );
    expect(syncLog).toMatchObject({
      leadId: lead.id,
      bitrixRecordId: BITRIX_LEAD_ID,
      status: 'failed',
    });
    expect(syncLog.errorMessage).toBeTruthy();

    // O lead local não pode ter sido parcialmente atualizado.
    const untouched = await asOrg(ORG, () =>
      prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }),
    );
    expect(untouched.bitrixStageLabel).toBeNull();
    expect(untouched.cadenceStage).toBeNull();
  });
});

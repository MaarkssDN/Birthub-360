import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyInboundCustomFields } from '../service/customFields.js';
import { bitrixSyncFailuresTotal } from '../service/metrics.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// Testes de unidade não devem depender do Redis real (CI sobe um serviço `redis:7-alpine` para o
// job de application gate — ver .github/workflows/ci.yml). Sem este mock, múltiplos `it()` deste
// arquivo reenviando o mesmo payload/assinatura colidem no mesmo fingerprint de
// `claimWebhookDelivery` (dedupe de entrega, Task 5) e um teste posterior é tratado como replay de
// um teste anterior — comportamento nunca visto localmente porque sem `REDIS_URL` o guard sempre
// faz fail-open ('unavailable'). A dedupe de entrega em si já tem sua própria cobertura (ver
// webhookReplayGuard.test.ts); aqui só precisa estar neutra para não interferir nos cenários deste
// arquivo (idempotência de negócio, RLS, métricas de falha).
const claimWebhookDeliveryMock = vi.fn().mockResolvedValue('fresh');
const releaseWebhookDeliveryMock = vi.fn().mockResolvedValue(undefined);
const validateWebhookTimestampMock = vi.fn().mockReturnValue({ valid: true });

vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: claimWebhookDeliveryMock,
  releaseWebhookDelivery: releaseWebhookDeliveryMock,
  validateWebhookTimestamp: validateWebhookTimestampMock,
  webhookDeliveryFingerprint: vi.fn(() => 'fingerprint-de-teste'),
}));

const contextStore: { tenantId?: string; bypassRls?: boolean }[] = [];
vi.mock('@/lib/async-context', () => ({
  requestContext: {
    run: async (store: { tenantId?: string; bypassRls?: boolean }, fn: () => unknown) => {
      contextStore.push(store);
      return fn();
    },
  },
}));

const prismaMock = {
  bitrixConnection: { findUnique: vi.fn() },
  lead: { findFirst: vi.fn(), updateMany: vi.fn() },
  contact: { updateMany: vi.fn() },
  bitrixSyncLog: { create: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

// Handoff 16→00 (onda-3): os publishes do webhook devem carregar idempotencyKey derivada do
// fingerprint da entrega (o Bitrix não envia id de evento). Mock para fixar as chaves.
const { meshPublishMock, enqueueBitrixWebhookEventMock } = vi.hoisted(() => ({
  meshPublishMock: vi.fn().mockResolvedValue(undefined),
  enqueueBitrixWebhookEventMock: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/queue/domainEventMesh.service', () => ({
  domainEventMesh: { publish: meshPublishMock },
}));
vi.mock('../bitrixWebhook.queue.js', () => ({
  enqueueBitrixWebhookEvent: enqueueBitrixWebhookEventMock,
  createBitrixWebhookWorker: vi.fn(),
}));

const clientMock = { callBitrix: vi.fn() };
vi.mock('../service/client.js', () => clientMock);

vi.mock('../service/customFields.js', () => ({
  resolveEnumMaps: vi.fn().mockResolvedValue(new Map()),
  applyInboundCustomFields: vi
    .fn()
    .mockReturnValue({ qualification: {}, leadFields: {}, contactRole: null, contactFields: {} }),
}));

const CONNECTION = {
  id: 'conn-1',
  organizationId: 'org-1',
  webhookUrl: 'https://portal.bitrix24.com.br/rest/1/token/',
  webhookSecret: 'segredo-correto',
  inboundEventsEnabled: true,
};

async function buildApp() {
  const { bitrixWebhookRoutes } = await import('../bitrix.webhook.js');
  const app = express();
  app.use(bitrixWebhookRoutes);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  contextStore.length = 0;
  prismaMock.bitrixSyncLog.create.mockResolvedValue({});
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.contact.updateMany.mockResolvedValue({ count: 1 });
  bitrixSyncFailuresTotal.reset();
});

/**
 * Fecha o item "Webhooks: QUEBRADOS" da auditoria — antes desta rota não existia NENHUM
 * endpoint de entrada; Bitrix→Atlas era 100% poll. Estes testes cobrem autenticação (segredo por
 * conexão, não HMAC — é o modelo real do webhook de saída do Bitrix), o escopo deliberadamente
 * estreito (só atualiza registros JÁ importados, nunca cria), e a garantia estrutural de que este
 * caminho nunca dispara push de volta ao Bitrix (o que fecharia um loop).
 */
describe('POST /webhook/:connectionId', () => {
  it('rejeita com 401 (não autenticável, nunca 400) quando auth.application_token está ausente', async () => {
    const app = await buildApp();
    const res = await request(app).post('/webhook/conn-1').send('event=ONCRMLEADUPDATE');
    expect(res.status).toBe(401);
    expect(prismaMock.bitrixConnection.findUnique).not.toHaveBeenCalled();
  });

  it('rejeita com 404 quando a conexão não existe, sem distinguir do caso "eventos desligados" (não vaza qual é o caso)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(null);
    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-inexistente')
      .send('auth[application_token]=qualquer');
    expect(res.status).toBe(404);
  });

  it('rejeita com 404 quando inboundEventsEnabled está desligado, mesmo com a conexão existindo', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue({
      ...CONNECTION,
      inboundEventsEnabled: false,
    });
    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto');
    expect(res.status).toBe(404);
  });

  it('rejeita com 401 quando o application_token não bate com o segredo salvo', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-errado');
    expect(res.status).toBe(401);
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
  });

  it('aceita com 200 e ignora eventos não suportados, em vez de derrubar o webhook no admin do Bitrix', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMCONTACTADD&data[FIELDS][ID]=1');
    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe('ONCRMCONTACTADD');
  });

  it('escopo estreito: quando o bitrixRecordId não corresponde a nenhum Lead JÁ IMPORTADO, não cria nada — só registra "skipped"', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue(null);
    const app = await buildApp();

    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    expect(res.status).toBe(200);
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'skipped', leadId: null }),
      }),
    );
  });

  it('atualiza o Lead local já importado com os dados atuais do Bitrix, dentro do contexto de tenant correto (RLS)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });

    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    expect(res.status).toBe(200);
    expect(clientMock.callBitrix).toHaveBeenCalledWith(CONNECTION.webhookUrl, 'crm.lead.get', {
      id: '123',
    });
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-local-1', organizationId: 'org-1' },
        data: expect.objectContaining({ bitrixStageLabel: 'IN_PROCESS' }),
      }),
    );
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'success', direction: 'inbound' }),
      }),
    );
    // O bootstrap (achar a conexão) usa bypassRls; o processamento do lead já roda escopado ao tenant certo.
    expect(contextStore.some((s) => s.bypassRls === true)).toBe(true);
    expect(contextStore.some((s) => s.tenantId === 'org-1')).toBe(true);
  });

  it('NUNCA dispara push/export de volta ao Bitrix a partir de um evento de entrada (evita loop Bitrix→webhook→Atlas→push→Bitrix)', async () => {
    // Verificação estrutural: o módulo do webhook não importa nada de outboundSync.js. Se
    // algum dia alguém adicionar essa chamada, este require vai continuar funcionando (o
    // teste em si não quebra), então o que prova a ausência de loop é a leitura de código —
    // este teste apenas documenta e fixa o comportamento observável: mesmo processando um
    // evento com sucesso, nenhuma chamada crm.lead.add/crm.lead.update de EXPORTAÇÃO ocorre,
    // só crm.lead.get (leitura).
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123' } });

    const app = await buildApp();
    await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    const methodsCalled = clientMock.callBitrix.mock.calls.map((c) => c[1]);
    expect(methodsCalled).not.toContain('crm.lead.add');
    expect(methodsCalled).not.toContain('crm.lead.update');
  });

  /**
   * Onda 7 — item 1 da missão ("sincronizações Bitrix que não falham em silêncio"): antes desta
   * correção, uma falha do webhook de ENTRADA só existia em BitrixSyncLog e no log de aplicação,
   * nunca somava em `bitrix_sync_failures_total` — a série Prometheus que a regra de alerta
   * `BitrixSyncFailuresHigh` observa. Diferente do push/pull automático (outboundSync.ts/
   * syncRules.ts), que já incrementavam a métrica em toda falha desde antes desta onda.
   */
  it('incrementa bitrix_sync_failures_total quando o processamento do evento falha (achado da Onda 7) e responde 200 imediato sem bloquear o portal', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockRejectedValue(
      new Error('Bitrix24 respondeu com erro de servidor (HTTP 502).'),
    );

    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    expect(res.status).toBe(200);
    await vi.waitFor(() => {
      expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'failed', direction: 'inbound' }),
        }),
      );
    });
    const metric = await bitrixSyncFailuresTotal.get();
    expect(metric.values).toContainEqual(
      expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
    );
  });

  it('responde 200 imediato (queued: true) e enfileira o evento via BullMQ quando a fila está ativa, preservando replay guard e tenancy no worker', async () => {
    enqueueBitrixWebhookEventMock.mockResolvedValueOnce(true);
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);

    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, queued: true });
    expect(enqueueBitrixWebhookEventMock).toHaveBeenCalledWith({
      organizationId: 'org-1',
      connectionId: 'conn-1',
      eventType: 'ONCRMLEADUPDATE',
      bitrixRecordId: '123',
      deliveryFingerprint: 'fingerprint-de-teste',
    });
    // Processamento não rodou no ciclo HTTP — foi delegado à fila BullMQ.
    expect(clientMock.callBitrix).not.toHaveBeenCalled();

    // Agora simula o worker BullMQ consumindo o job enfileirado:
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'CONVERTED' } });
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });

    const { processQueuedWebhookEvent } = await import('../bitrix.webhook.js');
    await processQueuedWebhookEvent(enqueueBitrixWebhookEventMock.mock.calls[0][0]);

    expect(clientMock.callBitrix).toHaveBeenCalledWith(CONNECTION.webhookUrl, 'crm.lead.get', {
      id: '123',
    });
    expect(contextStore.some((s) => s.tenantId === 'org-1')).toBe(true);
  });

  it('publica no domainEventMesh com idempotencyKey estável derivada do fingerprint da entrega (webhook reentregue não duplica evento)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });

    const app = await buildApp();
    await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');

    // webhookDeliveryFingerprint está mockado para 'fingerprint-de-teste' neste arquivo —
    // a chave é determinística por entrega: uma reentrega byte-a-byte do Bitrix gera a mesma
    // chave e o UNIQUE parcial da outbox descarta a duplicata.
    expect(meshPublishMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'BITRIX_WEBHOOK_RECEIVED' }),
      { idempotencyKey: 'bitrix-webhook:fingerprint-de-teste' },
    );
    expect(meshPublishMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'ENGAGEMENT_SIGNAL_RECEIVED' }),
      { idempotencyKey: 'bitrix-engagement:fingerprint-de-teste' },
    );
    const keys = meshPublishMock.mock.calls.map(
      (c) => (c[1] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('RETORNA 200 E IGNORA PROCESSAMENTO se a entrega for um webhook repetido (replay attack ou retry forçado)', async () => {
    claimWebhookDeliveryMock.mockResolvedValueOnce('replay');
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const res = await request(app)
      .post('/webhook/conn-1')
      .send(
        'event=ONCRMDEALUPDATE&data[FIELDS][ID]=100&auth[application_token]=segredo-correto&ts=1234567890',
      );

    expect(res.status).toBe(200);
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).not.toHaveBeenCalled();
  });

  it('RETORNA 401 se a requisição estiver muito defasada no tempo (stale)', async () => {
    validateWebhookTimestampMock.mockReturnValueOnce({ valid: false, reason: 'expired' });
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const res = await request(app)
      .post('/webhook/conn-1')
      .send(
        'event=ONCRMDEALUPDATE&data[FIELDS][ID]=100&auth[application_token]=segredo-correto&ts=1234567890',
      );

    expect(res.status).toBe(401);
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).not.toHaveBeenCalled();
  });

  it('falha ao enfileirar responde 500 e LIBERA o claim de replay (retry do Bitrix não é descartado como duplicado)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    enqueueBitrixWebhookEventMock.mockRejectedValueOnce(new Error('redis fora'));
    const app = await buildApp();
    const res = await request(app)
      .post('/webhook/conn-1')
      .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');
    expect(res.status).toBe(500);
    expect(releaseWebhookDeliveryMock).toHaveBeenCalledWith('bitrix', 'fingerprint-de-teste');
  });

  it('serializa eventos concorrentes da MESMA entidade (sem lost update) e não bloqueia entidades distintas', async () => {
    const { processEvent } = await import('../bitrix.webhook.js');
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    let active = 0;
    let maxActive = 0;
    clientMock.callBitrix.mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 20));
      active -= 1;
      return { result: { ID: '123', STATUS_ID: 'IN_PROCESS' } };
    });
    await Promise.all([
      processEvent('org-1', 'conn-1', CONNECTION.webhookUrl, 'ONCRMLEADUPDATE', '123', 'fp-a'),
      processEvent('org-1', 'conn-1', CONNECTION.webhookUrl, 'ONCRMLEADUPDATE', '123', 'fp-b'),
      processEvent('org-1', 'conn-1', CONNECTION.webhookUrl, 'ONCRMLEADUPDATE', '123', 'fp-c'),
    ]);
    expect(maxActive).toBe(1);
    expect(prismaMock.lead.updateMany).toHaveBeenCalledTimes(3);
    for (const call of prismaMock.lead.updateMany.mock.calls) {
      expect(call[0].where).toEqual({ id: 'lead-local-1', organizationId: 'org-1' });
    }
  });

  it('suprime eco: evento sem mudança real não reescreve nem republica no mesh', async () => {
    const { processEvent } = await import('../bitrix.webhook.js');
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      bitrixStageLabel: 'IN_PROCESS',
      contactId: null,
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });
    await processEvent('org-1', 'conn-1', CONNECTION.webhookUrl, 'ONCRMLEADUPDATE', '123', 'fp-eco');
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(meshPublishMock).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'skipped' }) }),
    );
  });

  it('suprime eco mesmo com contactRole preenchido, se o papel já é o gravado no contato', async () => {
    const { applyInboundCustomFields } = await import('../service/customFields.js');
    vi.mocked(applyInboundCustomFields).mockReturnValue({
      qualification: {},
      leadFields: {},
      contactRole: 'Decisor',
    });
    const { processEvent } = await import('../bitrix.webhook.js');
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      bitrixStageLabel: 'IN_PROCESS',
      contactId: 'contact-1',
      contact: { role: 'Decisor' },
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });
    await processEvent(
      'org-1',
      'conn-1',
      CONNECTION.webhookUrl,
      'ONCRMLEADUPDATE',
      '123',
      'fp-eco-role',
    );
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.contact.updateMany).not.toHaveBeenCalled();
    expect(meshPublishMock).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'skipped' }) }),
    );
  });

  it('contactRole diferente do gravado é mudança real: grava contato e publica', async () => {
    const { applyInboundCustomFields } = await import('../service/customFields.js');
    vi.mocked(applyInboundCustomFields).mockReturnValue({
      qualification: {},
      leadFields: {},
      contactRole: 'Influenciador',
    });
    const { processEvent } = await import('../bitrix.webhook.js');
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      bitrixStageLabel: 'IN_PROCESS',
      contactId: 'contact-1',
      contact: { role: 'Decisor' },
      qualification: null,
    });
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });
    await processEvent(
      'org-1',
      'conn-1',
      CONNECTION.webhookUrl,
      'ONCRMLEADUPDATE',
      '123',
      'fp-role',
    );
    expect(prismaMock.contact.updateMany).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1' },
      data: { role: 'Influenciador' },
    });
    expect(meshPublishMock).toHaveBeenCalled();
  });

  it('ONCRMLEADDELETE desvincula o ID local sem apagar o lead nem chamar o Bitrix', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-local-1',
      organizationId: 'org-1',
      bitrixLeadId: '123',
      contactId: null,
      qualification: null,
    });
    const { processEvent } = await import('../bitrix.webhook.js');
    await processEvent('org-1', 'conn-1', CONNECTION.webhookUrl, 'ONCRMLEADDELETE', '123', 'fp-del');
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-local-1', organizationId: 'org-1' },
      data: {
        bitrixLeadId: null,
        bitrixSyncStatus: 'failed',
        bitrixSyncError: 'Registro excluído no Bitrix24 — vínculo removido.',
      },
    });
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }),
    );
  /**
   * DSP-H50-WEBHOOK-TESTES-EXEC-20261217 — parte aplicável do plano
   * h50-webhook-testes-2026-12-17.md na pilha Rita isolada (contactFields
   * genérico + Origem preservada). Casos 1–3/5/8 do plano (tenant
   * updateMany, eco, DELETE, serialização) são da resolução Vega×Rita e
   * NÃO se aplicam aqui: nesta pilha a escrita de contato ainda é
   * `contact.update` por id, sem escopo de tenant.
   */
  describe('contactFields genérico + Origem (pilha Rita)', () => {
    const applyMock = vi.mocked(applyInboundCustomFields);
    function setupLead(contactId: string | null) {
      prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
      prismaMock.lead.findFirst.mockResolvedValue({
        id: 'lead-local-1',
        organizationId: 'org-1',
        bitrixLeadId: '123',
        contactId,
        qualification: { existente: 'preservado' },
      });
      clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });
      prismaMock.lead.update.mockResolvedValue({});
      prismaMock.contact.update.mockResolvedValue({});
    async function postUpdate() {
      const app = await buildApp();
      return request(app)
        .post('/webhook/conn-1')
        .send('auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123');
    it('grava contactFields inteiro (role + campo não-role) no contato vinculado', async () => {
      setupLead('contact-1');
      applyMock.mockReturnValueOnce({
        qualification: {},
        leadFields: {},
        contactRole: 'Decisor',
        contactFields: { role: 'Decisor', linkedin: 'https://linkedin.example/in/x' },
      });
      const res = await postUpdate();
      expect(res.status).toBe(200);
      expect(prismaMock.contact.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.contact.update).toHaveBeenCalledWith({
        where: { id: 'contact-1' },
        data: { role: 'Decisor', linkedin: 'https://linkedin.example/in/x' },
      });
      expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }),
      );
    it('Origem preservada: qualification.origemBitrix gravado sem tocar Lead.source e sem apagar qualification existente', async () => {
      setupLead(null);
      applyMock.mockReturnValueOnce({
        qualification: { origemBitrix: 'Google Ads' },
        leadFields: {},
        contactRole: null,
        contactFields: {},
      });
      const res = await postUpdate();
      expect(res.status).toBe(200);
      const data = prismaMock.lead.update.mock.calls[0][0].data;
      expect(data.qualification).toEqual({ existente: 'preservado', origemBitrix: 'Google Ads' });
      expect(data).not.toHaveProperty('source');
    it('sem contato vinculado: contactFields preenchido não grava contato e o fluxo do lead segue normal', async () => {
      setupLead(null);
      applyMock.mockReturnValueOnce({
        qualification: {},
        leadFields: {},
        contactRole: 'Decisor',
        contactFields: { role: 'Decisor', linkedin: 'https://linkedin.example/in/x' },
      });
      const res = await postUpdate();
      expect(res.status).toBe(200);
      expect(prismaMock.contact.update).not.toHaveBeenCalled();
      expect(prismaMock.lead.update).toHaveBeenCalledTimes(1);
      expect(meshPublishMock).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'BITRIX_WEBHOOK_RECEIVED' }),
        expect.anything(),
      );
      expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }),
      );
    it('contato removido no meio: contact.update rejeita e lead/mesh/log success são mantidos', async () => {
      setupLead('contact-removido');
      prismaMock.contact.update.mockRejectedValueOnce(new Error('Record not found'));
      applyMock.mockReturnValueOnce({
        qualification: {},
        leadFields: {},
        contactRole: 'Decisor',
        contactFields: { role: 'Decisor' },
      });
      const res = await postUpdate();
      expect(res.status).toBe(200);
      expect(prismaMock.lead.update).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }),
        );
      });
      expect(meshPublishMock).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'BITRIX_WEBHOOK_RECEIVED' }),
        expect.anything(),
      );
    it('contactFields vazio com contato vinculado não chama contact.update', async () => {
      setupLead('contact-1');
      applyMock.mockReturnValueOnce({
        qualification: {},
        leadFields: {},
        contactRole: null,
        contactFields: {},
      });
      const res = await postUpdate();
      expect(res.status).toBe(200);
      expect(prismaMock.contact.update).not.toHaveBeenCalled();
  });
});

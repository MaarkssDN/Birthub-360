import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ONDA-021 T03 — prova ponta a ponta do fluxo webhook→fila→worker→persistência SEM Redis real:
// a rota express real (bitrixWebhookRoutes), o módulo real da fila (bitrixWebhook.queue.ts —
// NÃO mockado aqui, diferente de bitrix.webhook.test.ts) e o processor canônico
// (processQueuedWebhookEvent→processEvent) rodam com BullMQ/prisma/Bitrix mockados.
// Cada cenário abaixo é uma linha de evidência do aceite T03: "200+queued:true" só é verdade
// porque o job enfileirado é efetivamente consumido e persistido pelo worker.

const {
  queueInstances,
  workerInstances,
  handlers,
  queuesEnabledFlag,
  recordDeadLetterMock,
  recordCompletedMock,
  registerMetricsMock,
  meshPublishMock,
} = vi.hoisted(() => {
  const queueInstances: Array<{ add: ReturnType<typeof vi.fn> }> = [];
  const workerInstances: Array<{
    processor: (job: { data: unknown }) => Promise<void>;
    emit: (event: string, ...args: unknown[]) => void;
  }> = [];
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    queueInstances,
    workerInstances,
    handlers,
    queuesEnabledFlag: { value: true },
    recordDeadLetterMock: vi.fn().mockResolvedValue(undefined),
    recordCompletedMock: vi.fn(),
    registerMetricsMock: vi.fn(),
    meshPublishMock: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('bullmq', () => ({
  Queue: class {
    add = vi.fn().mockResolvedValue({ id: 'job-1' });
    on = vi.fn().mockReturnThis();
    constructor() {
      queueInstances.push(this as never);
    }
  },
  Worker: class {
    processor: (job: { data: unknown }) => Promise<void>;
    constructor(_name: string, processor: (job: { data: unknown }) => Promise<void>) {
      this.processor = processor;
      workerInstances.push(this as never);
    }
    on(event: string, cb: (...args: unknown[]) => void) {
      const list = (handlers.get(event) ?? []) as Array<(...args: unknown[]) => void>;
      list.push(cb);
      handlers.set(event, list);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      for (const cb of (handlers.get(event) ?? []) as Array<(...args: unknown[]) => void>)
        cb(...args);
    }
  },
}));

vi.mock('@/lib/queue/redis.js', () => ({
  get connection() {
    return {};
  },
  get queuesEnabled() {
    return queuesEnabledFlag.value;
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/queue/deadLetter.js', () => ({
  isFinalAttempt: (made: number, configured?: number) => made >= (configured ?? 1),
  recordDeadLetter: recordDeadLetterMock,
}));

vi.mock('@/lib/queue/metrics.js', () => ({
  recordQueueJobCompleted: recordCompletedMock,
  registerQueueForMetrics: registerMetricsMock,
}));

// Replay guard com estado real de dedup: fingerprint determinístico por corpo+conexão e um
// Set que reproduz 'fresh'→'replay' na segunda entrega idêntica (como o Redis faria).
const { deliveredFingerprints } = vi.hoisted(() => ({
  deliveredFingerprints: new Set<string>(),
}));
vi.mock('@/shared/security/webhookReplayGuard', () => ({
  claimWebhookDelivery: vi.fn(async (_provider: string, fingerprint: string) => {
    if (deliveredFingerprints.has(fingerprint)) return 'replay' as const;
    deliveredFingerprints.add(fingerprint);
    return 'fresh' as const;
  }),
  releaseWebhookDelivery: vi.fn(async (_provider: string, fingerprint: string) => {
    deliveredFingerprints.delete(fingerprint);
  }),
  validateWebhookTimestamp: vi.fn().mockReturnValue({ valid: true }),
  // O fingerprint real (webhookReplayGuard) é um hash do corpo — NUNCA embute o payload cru
  // (que contém application_token). Este mock reproduz o contrato: determinístico por corpo,
  // opaco, sem vazar segredo para o jobId/dados do job.
  webhookDeliveryFingerprint: vi.fn(
    (connectionId: string, eventType: string, recordId: string, bodyJson: string) => {
      let h = 0x811c9dc5;
      const s = `${connectionId}|${eventType}|${recordId}|${bodyJson}`;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `fp-${h.toString(16)}`;
    },
  ),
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

vi.mock('@/lib/queue/domainEventMesh.service', () => ({
  domainEventMesh: { publish: meshPublishMock },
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

const LEAD = {
  id: 'lead-local-1',
  organizationId: 'org-1',
  bitrixLeadId: '123',
  contactId: null,
  qualification: null,
};

const WEBHOOK_BODY =
  'auth[application_token]=segredo-correto&event=ONCRMLEADUPDATE&data[FIELDS][ID]=123&ts=1700000000';

async function buildApp() {
  const { bitrixWebhookRoutes } = await import('../bitrix.webhook.js');
  const app = express();
  app.use(bitrixWebhookRoutes);
  return app;
}

/** Consome o job enfileirado como o worker real faria: processor interno do Worker mockado. */
async function drainQueueAsWorker(): Promise<void> {
  const worker = workerInstances.at(-1);
  expect(worker, 'worker da fila deve existir').toBeDefined();
  const addCall = queueInstances.at(-1)?.add.mock.calls.at(-1);
  expect(addCall, 'job deve ter sido adicionado à fila').toBeDefined();
  // add('process-event', jobData, opts) → processor recebe { data: jobData }.
  await worker!.processor({ data: addCall![1] });
}

beforeEach(() => {
  vi.clearAllMocks();
  contextStore.length = 0;
  deliveredFingerprints.clear();
  queuesEnabledFlag.value = true;
  // queueInstances NÃO é limpo: a fila é singleton do módulo cacheado entre testes — limpar o
  // array órfana a referência enquanto a instância real continua enfileirando. Usamos .at(-1).
  workerInstances.length = 0;
  handlers.clear();
  prismaMock.bitrixSyncLog.create.mockResolvedValue({});
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
});

describe('ONDA-021 T03 — fluxo ponta a ponta webhook→fila→worker→persistência', () => {
  it('CENÁRIO 1 — POST válido responde 200 queued:true, o job é enfileirado e o worker o consome: lead atualizado, sync log success e eventos no mesh', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue(LEAD);
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'IN_PROCESS' } });

    const app = await buildApp();
    const res = await request(app).post('/webhook/conn-1').send(WEBHOOK_BODY);

    // HTTP: 200 + queued:true
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, queued: true });

    // Fila real (módulo não mockado): job 'process-event' com jobId = fingerprint da entrega.
    const queue = queueInstances.at(-1);
    expect(queue, 'Queue da fila deve ter sido instanciada no boot do módulo').toBeDefined();
    const addCall = queue!.add.mock.calls[0];
    expect(addCall[0]).toBe('process-event');
    expect(addCall[2]).toEqual(
      expect.objectContaining({
        jobId: expect.stringMatching(/^bitrix-webhook-fp-[0-9a-f]+$/),
      }),
    );
    // Payload do job NÃO carrega webhookUrl/segredo (só ids + fingerprint).
    expect(addCall[1]).toEqual({
      organizationId: 'org-1',
      connectionId: 'conn-1',
      eventType: 'ONCRMLEADUPDATE',
      bitrixRecordId: '123',
      deliveryFingerprint: expect.stringMatching(/^fp-[0-9a-f]+$/),
    });
    expect(JSON.stringify(addCall[1])).not.toContain('segredo-correto');
    expect(JSON.stringify(addCall[1])).not.toContain('webhookUrl');

    // Processamento NÃO aconteceu no ciclo HTTP (prova de que queued:true delega à fila).
    expect(clientMock.callBitrix).not.toHaveBeenCalled();

    // Worker registrado (como createBitrixWebhookWorker faria no boot) consome o job:
    const { createBitrixWebhookWorker, processQueuedWebhookEvent } = await import(
      '../bitrix.webhook.js'
    );
    createBitrixWebhookWorker(processQueuedWebhookEvent);
    await drainQueueAsWorker();

    // Persistência comprovada: lead atualizado dentro do tenant, sync log success.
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
        data: expect.objectContaining({
          status: 'success',
          direction: 'inbound',
          leadId: 'lead-local-1',
        }),
      }),
    );
    expect(contextStore.some((s) => s.tenantId === 'org-1')).toBe(true);
    expect(contextStore.some((s) => s.bypassRls === true)).toBe(true);

    // Mesh com idempotencyKey derivada do fingerprint (dedup de publicação).
    const keys = meshPublishMock.mock.calls.map(
      (c) => (c[1] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toContainEqual(expect.stringContaining('bitrix-webhook:fp-'));
    expect(new Set(keys).size).toBe(keys.length);

    // Métrica de concluído emitida pelo worker real.
    workerInstances.at(-1)!.emit('completed', { id: 'job-1' });
    expect(recordCompletedMock).toHaveBeenCalledWith('bitrix-webhook-inbound');
  });

  it('CENÁRIO 2 — reentrega byte-a-byte do Bitrix é deduplicada: segundo POST retorna duplicate-delivery e NÃO enfileira de novo (idempotência ponta a ponta)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const first = await request(app).post('/webhook/conn-1').send(WEBHOOK_BODY);
    expect(first.status).toBe(200);
    expect(first.body.queued).toBe(true);
    expect(queueInstances.at(-1)!.add).toHaveBeenCalledTimes(1);

    // Mesma entrega (mesmos bytes) → replay guard marca 'replay' → resposta de duplicata.
    const second = await request(app).post('/webhook/conn-1').send(WEBHOOK_BODY);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ success: true, outcome: 'duplicate-delivery' });
    expect(queueInstances.at(-1)!.add).toHaveBeenCalledTimes(1); // nenhum job novo
  });

  it('CENÁRIO 3 — evento fora de ordem/não suportado é aceito com 200 ignored e não toca a fila', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    const app = await buildApp();

    const res = await request(app)
      .post('/webhook/conn-1')
      .send(
        'auth[application_token]=segredo-correto&event=ONCRMCONTACTADD&data[FIELDS][ID]=55&ts=1700000001',
      );

    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe('ONCRMCONTACTADD');
    expect(queueInstances.at(-1)?.add ?? vi.fn()).not.toHaveBeenCalled();
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
  });

  it('CENÁRIO 4 — falha no processamento → tentativas intermediárias NÃO gravam DLQ; falha na tentativa final grava dead-letter com tenant e payload sanitizável', async () => {
    const { createBitrixWebhookWorker, processQueuedWebhookEvent } = await import(
      '../bitrix.webhook.js'
    );
    createBitrixWebhookWorker(processQueuedWebhookEvent);
    const worker = workerInstances.at(-1)!;
    const job = {
      id: 'job-fail-1',
      name: 'process-event',
      attemptsMade: 1,
      opts: { attempts: 5 },
      data: {
        organizationId: 'org-1',
        connectionId: 'conn-1',
        eventType: 'ONCRMLEADUPDATE',
        bitrixRecordId: '123',
        deliveryFingerprint: 'fp-x',
      },
    };

    // Tentativas 1..4 (não finais): sem dead-letter.
    for (const made of [1, 2, 3, 4]) {
      worker.emit('failed', { ...job, attemptsMade: made }, new Error('timeout transitório'));
    }
    expect(recordDeadLetterMock).not.toHaveBeenCalled();

    // Tentativa 5 (final): dead-letter com organização e dados do job.
    worker.emit('failed', { ...job, attemptsMade: 5 }, new Error('Bitrix24 HTTP 500'));
    expect(recordDeadLetterMock).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: 'bitrix-webhook-inbound',
        jobId: 'job-fail-1',
        organizationId: 'org-1',
        attemptsMade: 5,
      }),
    );
  });

  it('CENÁRIO 5 — job enfileirado com tenant divergente/conexão desabilitada é descartado SEM efeito colateral (isolamento multi-tenant no consumer)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue({
      ...CONNECTION,
      organizationId: 'org-diferente', // payload diz org-1, conexão real é org-diferente
    });

    const { processQueuedWebhookEvent } = await import('../bitrix.webhook.js');
    await processQueuedWebhookEvent({
      organizationId: 'org-1',
      connectionId: 'conn-1',
      eventType: 'ONCRMLEADUPDATE',
      bitrixRecordId: '123',
      deliveryFingerprint: 'fp-forjado',
    });

    // Nenhuma leitura/escrita de lead, nenhuma chamada ao Bitrix, nenhum sync log.
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncLog.create).not.toHaveBeenCalled();
  });

  it('CENÁRIO 6 — fallback sem fila (queuesEnabled=false): 200 queued:false e processamento em background ainda persiste (degradação segura)', async () => {
    // A fila é singleton criada em tempo de import: para simular "Redis desligado" é preciso
    // resetar o registry de módulos ANTES do primeiro import com a flag falsa.
    vi.resetModules();
    queuesEnabledFlag.value = false;
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue(LEAD);
    clientMock.callBitrix.mockResolvedValue({ result: { ID: '123', STATUS_ID: 'WON' } });

    const app = await buildApp();
    const res = await request(app).post('/webhook/conn-1').send(WEBHOOK_BODY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, queued: false });
    // Com filas desligadas não existe Queue real — enqueue retorna false e a rota processa
    // em background (void processEvent). Aguarda a persistência assíncrona.
    await vi.waitFor(() => {
      expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'success', direction: 'inbound' }),
        }),
      );
    });
    expect(prismaMock.lead.updateMany).toHaveBeenCalled();
  });

  it('CENÁRIO 7 — falha de persistência registra BitrixSyncLog failed + métrica bitrix_sync_failures_total (observabilidade, sem silêncio)', async () => {
    prismaMock.bitrixConnection.findUnique.mockResolvedValue(CONNECTION);
    prismaMock.lead.findFirst.mockResolvedValue(LEAD);
    clientMock.callBitrix.mockRejectedValue(new Error('Bitrix24 timeout'));

    const { processQueuedWebhookEvent } = await import('../bitrix.webhook.js');
    await expect(
      processQueuedWebhookEvent({
        organizationId: 'org-1',
        connectionId: 'conn-1',
        eventType: 'ONCRMLEADUPDATE',
        bitrixRecordId: '123',
        deliveryFingerprint: 'fp-erro',
      }),
    ).rejects.toThrow('Bitrix24 timeout');

    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          direction: 'inbound',
          leadId: 'lead-local-1',
        }),
      }),
    );
    // Após o resetModules do cenário 6, o módulo de métricas também foi reavaliado —
    // importar a MESMA instância nova que o webhook reimportado usa.
    const { bitrixSyncFailuresTotal: freshMetric } = await import('../service/metrics.js');
    const metric = await freshMetric.get();
    expect(metric.values).toContainEqual(
      expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
    );
  });
});

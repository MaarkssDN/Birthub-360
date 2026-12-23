/* eslint-disable @typescript-eslint/no-explicit-any -- ver justificativa no local de uso (CloseableWorker) */
import type { Worker } from 'bullmq';
import { env } from '../config/env.js';
import {
  createColdLeadsScannerWorker,
  scheduleColdLeadsScannerJob,
} from '../features/automations/application/cold-leads-scanner.service.js';
import {
  createStagnationScannerWorker,
  scheduleStagnationScannerJob,
} from '../features/automations/application/stagnation-scanner.service.js';
import {
  createCadenceRunWorker,
  scheduleCadenceRunJob,
} from '../features/cadence/jobs/cadenceRun.worker.js';
import { MeetingSynthesisService } from '../features/chatbook/services/meeting-synthesis.service.js';
import {
  createForecastSnapshotWorker,
  scheduleForecastSnapshotJob,
} from '../features/commercial-intelligence/jobs/forecastSnapshotWeekly.worker.js';
import { createCopilotoTranscriptionWorker } from '../features/copiloto-ia/jobs/transcribeConversation.worker.js';
import {
  createAutoAnonymizeWorker,
  scheduleAutoAnonymizeJob,
} from '../features/crm/jobs/autoAnonymizeDisqualified.worker.js';
import {
  createExecutiveSummaryWorker,
  scheduleExecutiveSummaryJob,
} from '../features/crm/jobs/dailyExecutiveSummary.worker.js';
import {
  createDeduplicationWorker,
  scheduleDeduplicationJob,
} from '../features/crm/jobs/deduplication.worker.js';
import {
  createFollowUpWorker,
  scheduleFollowUpJobs,
} from '../features/crm/jobs/followUp.worker.js';
import {
  createWeeklyPdfReportWorker,
  scheduleWeeklyPdfReportJob,
} from '../features/crm/jobs/weeklyPdfReport.worker.js';
import { enabledOrganizations } from '../features/integrations/birth-voice/coldCall.service.js';
// ONDA-021 P0-01: consumidor da fila 'bitrix-webhook-inbound' no modo embutido — sem ele o
// webhook de entrada respondia 200 {queued:true} e os eventos se perdiam em silêncio.
import { createBitrixWebhookWorker } from '../features/integrations/bitrix/bitrix.webhook.js';
import {
  createBitrixDriftScanWorker,
  scheduleBitrixDriftScanJob,
} from '../features/integrations/bitrix/jobs/bitrixDriftScan.worker.js';
import {
  createBitrixExtractionPurgeWorker,
  scheduleBitrixExtractionPurgeJob,
} from '../features/integrations/bitrix/jobs/bitrixExtractionPurge.worker.js';
import {
  createAgentMemoryCleanupWorker,
  scheduleAgentMemoryCleanupJob,
} from '../features/intelligence/jobs/agentMemoryCleanup.worker.js';
import {
  createCompensationIntentRecoveryWorker,
  scheduleCompensationIntentRecoveryJob,
} from '../features/intelligence/jobs/compensationIntentRecovery.worker.js';
import { enabledOrganizations as swarmSchedulerEnabledOrganizations } from '../features/intelligence/services/swarmScheduler.service.js';
import {
  createWinLossAnalysisWorker,
  scheduleWinLossAnalysisJob,
} from '../features/intelligence/services/winLossAnalysis.worker.js';
import {
  createLandingLeadRetentionWorker,
  scheduleLandingLeadRetentionJob,
} from '../features/lgpd/jobs/landingLeadRetention.worker.js';
import {
  createAccountIntelligenceInsightsWorker,
  scheduleAccountIntelligenceInsightsJob,
} from '../features/market-intelligence/jobs/accountIntelligenceInsights.worker.js';
import {
  accountIntelligenceSchedulerQueue,
  createAccountIntelligenceSchedulerWorker,
} from '../features/market-intelligence/jobs/accountIntelligenceScheduler.worker.js';
import { logger } from '../lib/logger.js';
import { createAgentWorker } from '../lib/queue/agent.worker.js';
import { createBitrixOutboundWorker } from '../lib/queue/bitrixOutbound.queue.js';
import { createBitrixSyncWorker, scheduleBitrixSync } from '../lib/queue/bitrixSync.worker.js';
import {
  createCheckpointerPruneWorker,
  scheduleCheckpointerPrune,
} from '../lib/queue/checkpointerPrune.worker.js';
import { createColdCallWorker, scheduleColdCallCampaigns } from '../lib/queue/coldCall.worker.js';
import { createEnrichmentWorker } from '../lib/queue/enrichment.queue.js';
import { createEnrichmentCascadeWorker } from '../lib/queue/enrichmentCascade.worker.js';
import { createExternalCrmOutboundWorker } from '../lib/queue/externalCrmOutbound.queue.js';
import { createLeadsWorker } from '../lib/queue/index.js';
import { createKnowledgeIngestionWorker } from '../lib/queue/knowledgeIngestion.worker.js';
import { registerWorkerForRuntimeMetrics } from '../lib/queue/metrics.js';
// ACH-16-05: as 4 fábricas abaixo (agent-memory-cleanup acima, news-monitor e whatsapp-command
// abaixo, account-intelligence-insights acima) já eram criadas em worker.ts (processo dedicado)
// mas ficavam de fora do modo embutido — tests/unit/architecture/worker-registry-parity.test.ts
// pegou a divergência. Sem elas aqui, um dev local rodando só `npm run dev` com
// ENABLE_EMBEDDED_WORKERS=true (sem o processo `worker.ts` separado) nunca via essas filas
// processadas, de forma silenciosa.
import {
  createNewsMonitorWorker,
  scheduleGlobalNewsScan,
} from '../lib/queue/newsMonitor.worker.js';
import type { OutboxRelay } from '../lib/queue/outbox/outboxRelay.service.js';
// MEL-21 (Onda 3): relay da DomainEventOutbox no processo web — cobre o modo embutido
// (ENABLE_EMBEDDED_WORKERS, sem worker.ts dedicado) e retries de FAILED/PENDING. No modo
// com worker dedicado ambos os processos podem rodar relay: claimBatch usa
// FOR UPDATE SKIP LOCKED e o ConsumptionStore deduplica por consumidor.
import { startDomainEventOutboxRelay } from '../lib/queue/outbox/prismaRuntime.js';
import { queuesEnabled } from '../lib/queue/redis.js';
import { createSearchWorker } from '../lib/queue/search.queue.js';
import {
  createSwarmSchedulerWorker,
  scheduleSwarmScheduler,
} from '../lib/queue/swarmScheduler.worker.js';
import { createWhatsAppCommandWorker } from '../lib/queue/whatsappCommand.worker.js';
import { createWhatsAppSignalWorker } from '../lib/queue/whatsappSignal.worker.js';
import { registerWorkerForRuntimeMetrics } from '../lib/queue/metrics.js';
import { initMeiliIndexes } from '../lib/search/index.js';
// ONDA-034/T02: schedulers voice-hub sem caller (ONDA-011 C-06) — purge LGPD de CallLog e
// amostragem de SLA. Gate duplo: no modo embutido seguem o mesmo gate dos demais workers
// (ENABLE_EMBEDDED_WORKERS + Redis) E a flag VOICE_HUB_SCHEDULERS_ENABLED (default off) —
// o purge é cross-tenant e o SLA faz fan-out de writes por tenant, então nunca sobem sem
// opt-in explícito, nem no processo worker.ts dedicado.
import { startRetentionScheduler } from '../lib/voice-hub/services/retentionScheduler.js';
import { startSlaScheduler } from '../lib/voice-hub/services/slaScheduler.js';
// MEL-08 (Onda 2): consumidor da fila BullMQ 'webhooks' — ver worker.ts (mesmo registro no
// processo dedicado). Sem ele, o modo embutido (ENABLE_EMBEDDED_WORKERS) enfileirava entregas
// de webhook que nunca eram processadas.
import { startWebhookWorker } from '../lib/voice-hub/services/webhook.worker.js';

// `unknown` não serve aqui: os workers reais guardados neste handle têm DataType/ResultType todos
// diferentes entre si (AgentJobData, EnrichmentJobData, WhatsAppSignalJobData, void, objetos de
// contagem específicos etc.) — a posição contravariante do parâmetro `job` em `Processor` rejeita
// `unknown` como supertipo comum. `any` é o único jeito de expressar "qualquer Worker, não importa
// o tipo do job" numa única referência que só é usada para chamar `.close()` no shutdown.
type CloseableWorker = Worker<any, any, string> | null;

/**
 * Handle mutável com todas as referências de worker embutido criadas no boot — inclusive as duas
 * que só existem depois de uma consulta assíncrona ao banco (coldCallWorker/swarmSchedulerWorker,
 * preenchidas por fora do fluxo síncrono de `startEmbeddedWorkers`). `createGracefulShutdown`
 * (shutdown.ts) lê estes campos no momento do sinal de encerramento, não no momento da criação do
 * handle — o mesmo comportamento (e a mesma janela de corrida, documentada) do server.ts original.
 */
export interface EmbeddedWorkersHandle {
  leadsWorker: CloseableWorker;
  knowledgeIngestionWorker: CloseableWorker;
  agentWorker: CloseableWorker;
  enrichmentWorker: CloseableWorker;
  enrichmentCascadeWorker: CloseableWorker;
  whatsappSignalWorker: CloseableWorker;
  whatsappCommandWorker: CloseableWorker;
  bitrixSyncWorker: CloseableWorker;
  bitrixOutboundWorker: CloseableWorker;
  /** Consumidor da fila 'bitrix-webhook-inbound' (webhook Bitrix→Atlas) — ONDA-021 P0-01. */
  bitrixWebhookWorker: CloseableWorker;
  externalCrmOutboundWorker: CloseableWorker;
  bitrixExtractionPurgeWorker: CloseableWorker;
  /** Scan periódico de drift Bitrix ↔ banco local (fila 'bitrix-drift-scan', cron 6h). */
  bitrixDriftScanWorker: CloseableWorker;
  followUpWorker: CloseableWorker;
  execSummaryWorker: CloseableWorker;
  deduplicationWorker: CloseableWorker;
  winLossWorker: CloseableWorker;
  pdfWorker: CloseableWorker;
  autoAnonymizeWorker: CloseableWorker;
  /** Sweep de retenção LGPD dos leads `landing_360` (>90d sem avanço → eraseDataSubject). */
  landingLeadRetentionWorker: CloseableWorker;
  coldLeadsScannerWorker: CloseableWorker;
  stagnationScannerWorker: CloseableWorker;
  accountIntelligenceSchedulerWorker: CloseableWorker;
  /** Snapshot semanal do Forecast (Comercial Inteligente) — já registrado em worker.ts; aqui para o modo embutido não ficar sem ele. */
  forecastSnapshotWorker: CloseableWorker;
  /** Transcrição de conversa do Copiloto IA (Onda 3) — mesmo raciocínio do forecastSnapshotWorker acima. */
  copilotoTranscriptionWorker: CloseableWorker;
  /** ACH-16-05: já registrados em worker.ts, faltavam aqui — ver comentário nos imports acima. */
  newsMonitorWorker: CloseableWorker;
  cadenceRunWorker: CloseableWorker;
  checkpointerPruneWorker: CloseableWorker;
  agentMemoryCleanupWorker: CloseableWorker;
  /** Drenagem periódica de intents de compensação (org sem tráfego não depende de leitura). */
  compensationIntentRecoveryWorker: CloseableWorker;
  accountIntelligenceInsightsWorker: CloseableWorker;
  searchWorker: CloseableWorker;
  coldCallWorker: CloseableWorker;
  swarmSchedulerWorker: CloseableWorker;
  /** Consumidor da fila 'webhooks' (entregas de saída com HMAC/retry/DLQ) — MEL-08, Onda 2. */
  webhookWorker: CloseableWorker;
  /** Purge diário de retenção LGPD de CallLog (fila 'callLogRetention') — ONDA-034/T02. */
  callLogRetentionWorker: CloseableWorker;
  /** Amostragem de readiness da plataforma a cada 5min (fila 'platformSlaCheck') — ONDA-034/T02. */
  platformSlaWorker: CloseableWorker;
  /** MEL-21: relay da outbox transacional de eventos de domínio (null fora do modo prisma). */
  domainEventOutboxRelay: OutboxRelay | null;
}

/**
 * Cria (quando ENABLE_EMBEDDED_WORKERS + Redis habilitados) e agenda todos os workers/jobs
 * embutidos do processo HTTP. Gated por ENABLE_EMBEDDED_WORKERS: um BullMQ Worker (diferente de
 * uma Queue) conecta no Redis avidamente ao ser criado — sem Redis disponível, isso derruba o
 * processo. Isolado do processo `worker.ts` dedicado: só cria workers aqui se explícito, senão
 * eles rodam exclusivamente lá.
 *
 * Deve ser chamado depois de `app.listen(...)` (mesma posição do server.ts original) — os
 * workers não bloqueiam a porta HTTP subindo, e uma falha ao agendar um job individual é
 * capturada e logada (não derruba o processo), preservando o mesmo tratamento de falha do
 * server.ts original.
 */
export function startEmbeddedWorkers(): EmbeddedWorkersHandle {
  const embeddedWorkersEnabled = queuesEnabled && env.ENABLE_EMBEDDED_WORKERS;

  const handle: EmbeddedWorkersHandle = {
    leadsWorker: embeddedWorkersEnabled ? createLeadsWorker() : null,
    knowledgeIngestionWorker: embeddedWorkersEnabled ? createKnowledgeIngestionWorker() : null,
    agentWorker: embeddedWorkersEnabled ? createAgentWorker() : null,
    enrichmentWorker: embeddedWorkersEnabled ? createEnrichmentWorker() : null,
    enrichmentCascadeWorker: embeddedWorkersEnabled ? createEnrichmentCascadeWorker() : null,
    whatsappSignalWorker: embeddedWorkersEnabled ? createWhatsAppSignalWorker() : null,
    whatsappCommandWorker: embeddedWorkersEnabled ? createWhatsAppCommandWorker() : null,
    bitrixSyncWorker: embeddedWorkersEnabled ? createBitrixSyncWorker() : null,
    bitrixOutboundWorker: embeddedWorkersEnabled ? createBitrixOutboundWorker() : null,
    bitrixWebhookWorker: embeddedWorkersEnabled ? createBitrixWebhookWorker() : null,
    externalCrmOutboundWorker: embeddedWorkersEnabled ? createExternalCrmOutboundWorker() : null,
    bitrixExtractionPurgeWorker: embeddedWorkersEnabled
      ? createBitrixExtractionPurgeWorker()
      : null,
    bitrixDriftScanWorker: embeddedWorkersEnabled ? createBitrixDriftScanWorker() : null,
    followUpWorker: embeddedWorkersEnabled ? createFollowUpWorker() : null,
    execSummaryWorker: embeddedWorkersEnabled ? createExecutiveSummaryWorker() : null,
    deduplicationWorker: embeddedWorkersEnabled ? createDeduplicationWorker() : null,
    winLossWorker: embeddedWorkersEnabled ? createWinLossAnalysisWorker() : null,
    pdfWorker: embeddedWorkersEnabled ? createWeeklyPdfReportWorker() : null,
    autoAnonymizeWorker: embeddedWorkersEnabled ? createAutoAnonymizeWorker() : null,
    landingLeadRetentionWorker: embeddedWorkersEnabled ? createLandingLeadRetentionWorker() : null,
    coldLeadsScannerWorker: embeddedWorkersEnabled ? createColdLeadsScannerWorker() : null,
    stagnationScannerWorker: embeddedWorkersEnabled ? createStagnationScannerWorker() : null,
    accountIntelligenceSchedulerWorker: embeddedWorkersEnabled
      ? createAccountIntelligenceSchedulerWorker()
      : null,
    forecastSnapshotWorker: embeddedWorkersEnabled ? createForecastSnapshotWorker() : null,
    copilotoTranscriptionWorker: embeddedWorkersEnabled
      ? createCopilotoTranscriptionWorker({ meetingSynthesisPort: new MeetingSynthesisService() })
      : null,
    newsMonitorWorker: embeddedWorkersEnabled ? createNewsMonitorWorker() : null,
    checkpointerPruneWorker: embeddedWorkersEnabled ? createCheckpointerPruneWorker() : null,
    cadenceRunWorker: embeddedWorkersEnabled ? createCadenceRunWorker() : null,
    agentMemoryCleanupWorker: embeddedWorkersEnabled ? createAgentMemoryCleanupWorker() : null,
    compensationIntentRecoveryWorker: embeddedWorkersEnabled
      ? createCompensationIntentRecoveryWorker()
      : null,
    accountIntelligenceInsightsWorker: embeddedWorkersEnabled
      ? createAccountIntelligenceInsightsWorker()
      : null,
    searchWorker: null,
    coldCallWorker: null,
    swarmSchedulerWorker: null,
    webhookWorker: embeddedWorkersEnabled ? startWebhookWorker() : null,
    callLogRetentionWorker:
      embeddedWorkersEnabled && env.VOICE_HUB_SCHEDULERS_ENABLED
        ? (startRetentionScheduler()?.worker ?? null)
        : null,
    platformSlaWorker:
      embeddedWorkersEnabled && env.VOICE_HUB_SCHEDULERS_ENABLED
        ? (startSlaScheduler()?.worker ?? null)
        : null,
    // MEL-21: o relay fala direto com o Postgres (claimBatch/ConsumptionStore), mas só faz
    // sentido onde os eventos são consumidos. Em topologia com worker.ts dedicado, cada
    // réplica web iniciaria um relay próprio (scan listTenants + claimBatch por tenant a
    // cada intervalo) — por isso o padrão segue ENABLE_EMBEDDED_WORKERS. Override explícito
    // via DOMAIN_EVENT_OUTBOX_RELAY=1 para topologias web-only sem worker dedicado.
    // Retorna null fora do modo DOMAIN_EVENT_OUTBOX=prisma — no-op seguro.
    domainEventOutboxRelay:
      embeddedWorkersEnabled || process.env.DOMAIN_EVENT_OUTBOX_RELAY === '1'
        ? startDomainEventOutboxRelay()
        : null,
  };

  // Sem Redis, `.add()` chega a enfileirar o comando e falha ao dar baixa nas retries —
  // o próprio `.catch()` abaixo não é suficiente pra cobrir esse caminho interno do BullMQ,
  // que já causou uma promise rejection não tratada (derrubando o processo) mesmo com ele. O
  // guard global (`registerProcessGuards`, chamado no topo de server.ts) cobre esse caso residual.
  if (embeddedWorkersEnabled) {
    scheduleBitrixSync().catch((err) =>
      logger.error({ err }, 'Falha ao agendar a sincronização automática do Bitrix'),
    );
    scheduleBitrixExtractionPurgeJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de expurgo de extrações Bitrix'),
    );
    scheduleBitrixDriftScanJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de scan de drift Bitrix'),
    );
    scheduleFollowUpJobs().catch((err) =>
      logger.error({ err }, 'Falha ao agendar jobs de follow-up'),
    );
    scheduleExecutiveSummaryJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de summary executivo'),
    );
    scheduleDeduplicationJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de deduplicacao'),
    );
    scheduleWinLossAnalysisJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de win/loss analysis'),
    );
    scheduleWeeklyPdfReportJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job do pdf semanal'),
    );
    scheduleAutoAnonymizeJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de anonimização automática'),
    );
    scheduleLandingLeadRetentionJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de retenção de leads da landing'),
    );
    scheduleColdLeadsScannerJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job do cold leads scanner'),
    );
    accountIntelligenceSchedulerQueue
      .upsertJobScheduler(
        'daily-ldr-scheduler',
        { pattern: '0 2 * * *' },
        { name: 'accountIntelligenceScheduler', data: {} },
      )
      .catch((err) => logger.error({ err }, 'Falha ao agendar job do LDR scheduler'));
    scheduleStagnationScannerJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job do stagnation scanner'),
    );
    scheduleForecastSnapshotJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar o snapshot semanal de forecast'),
    );
    scheduleCadenceRunJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de execução de cadência'),
    );
    scheduleAgentMemoryCleanupJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de limpeza de memória do agente'),
    );
    scheduleCompensationIntentRecoveryJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de drenagem de intents de compensação'),
    );
    scheduleAccountIntelligenceInsightsJob().catch((err) =>
      logger.error({ err }, 'Falha ao agendar job de insights de account intelligence'),
    );
    scheduleGlobalNewsScan().catch((err) =>
      logger.error({ err }, 'Falha ao agendar o job de monitoramento de noticias'),
    );
    scheduleCheckpointerPrune().catch((err) =>
      logger.error({ err }, 'Falha ao agendar checkpointer prune'),
    );
  }

  // Instrumentação comum (stalled/retry/error) também no modo embutido — antes só o
  // processo dedicado registrava, e 'error' sem listener derrubava o servidor web.
  for (const [name, worker] of Object.entries(handle)) {
    if (worker && typeof (worker as CloseableWorker)?.on === 'function') {
      registerWorkerForRuntimeMetrics(name, worker as CloseableWorker);
    }
  }

  handle.searchWorker = embeddedWorkersEnabled && env.ENABLE_SEARCH ? createSearchWorker() : null;
  registerWorkerForRuntimeMetrics('searchWorker', handle.searchWorker);
  if (queuesEnabled && env.ENABLE_SEARCH) {
    initMeiliIndexes().catch(() => logger.warn('Meilisearch offline'));
  }

  // Preenchidos de forma assíncrona (dependem de uma consulta ao banco para saber se alguma
  // organização tem a feature habilitada) — de propósito não bloqueiam o retorno desta função,
  // mesmo comportamento "fire and forget" do server.ts original.
  enabledOrganizations()
    .then((coldCallOrgs) => {
      handle.coldCallWorker =
        embeddedWorkersEnabled && coldCallOrgs.length > 0 ? createColdCallWorker() : null;
      registerWorkerForRuntimeMetrics('coldCallWorker', handle.coldCallWorker);
      if (handle.coldCallWorker) {
        scheduleColdCallCampaigns().catch((err) =>
          logger.error({ err }, 'Falha ao agendar a campanha de prospecção fria'),
        );
      }
    })
    .catch(() => null);

  swarmSchedulerEnabledOrganizations()
    .then((swarmOrgs) => {
      handle.swarmSchedulerWorker =
        embeddedWorkersEnabled && swarmOrgs.length > 0 ? createSwarmSchedulerWorker() : null;
      registerWorkerForRuntimeMetrics('swarmSchedulerWorker', handle.swarmSchedulerWorker);
      if (handle.swarmSchedulerWorker) {
        scheduleSwarmScheduler().catch((err) =>
          logger.error({ err }, 'Falha ao agendar o enxame autônomo'),
        );
      }
    })
    .catch(() => null);

  return handle;
}

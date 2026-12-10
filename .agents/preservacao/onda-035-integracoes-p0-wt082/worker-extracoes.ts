import { initTracing } from './src/lib/tracing.js';
initTracing();

import { registerProcessGuards } from './src/lib/process-guards.js';
registerProcessGuards();

import { startWorkerServer } from './src/bootstrap/workerServer.js';
import { logger } from './src/lib/logger.js';
import { setWorkerProcessUp } from './src/lib/queue/metrics.js';

import { createWhatsAppSignalWorker } from './src/lib/queue/whatsappSignal.worker.js';
import { createWhatsAppCommandWorker } from './src/lib/queue/whatsappCommand.worker.js';
import { createBitrixSyncWorker, scheduleBitrixSync } from './src/lib/queue/bitrixSync.worker.js';
import { createBitrixOutboundWorker } from './src/lib/queue/bitrixOutbound.queue.js';
import {
  createBitrixExtractionPurgeWorker,
  scheduleBitrixExtractionPurgeJob,
} from './src/features/integrations/bitrix/jobs/bitrixExtractionPurge.worker.js';
// ONDA-021 P0-01 (PEND-115): consumidor da fila 'bitrix-webhook-inbound' também neste
// entrypoint de extrações — sem ele, eventos inbound enfileirados ficariam sem consumidor
// quando só este processo estiver no ar.
import { createBitrixWebhookWorker } from './src/features/integrations/bitrix/bitrix.webhook.js';

async function start() {
  const whatsappSignalWorker = createWhatsAppSignalWorker();
  const whatsappCommandWorker = createWhatsAppCommandWorker();
  const bitrixSyncWorker = createBitrixSyncWorker();
  const bitrixOutboundWorker = createBitrixOutboundWorker();
  const bitrixExtractionPurgeWorker = createBitrixExtractionPurgeWorker();
  const bitrixWebhookInboundWorker = createBitrixWebhookWorker();

  const workers = [
    { name: 'whatsapp-conversation-signal', worker: whatsappSignalWorker },
    { name: 'whatsapp-command', worker: whatsappCommandWorker },
    { name: 'bitrix-sync', worker: bitrixSyncWorker },
    { name: 'bitrix-outbound-sync', worker: bitrixOutboundWorker },
    { name: 'bitrix-extraction-purge', worker: bitrixExtractionPurgeWorker },
    { name: 'bitrix-webhook-inbound', worker: bitrixWebhookInboundWorker },
  ];

  await startWorkerServer(
    workers,
    async () => {
      await scheduleBitrixSync();
      await scheduleBitrixExtractionPurgeJob();
    },
    'extracoes'
  );
}

start().catch((err) => {
  setWorkerProcessUp(false);
  logger.fatal({ err }, 'worker-extracoes.ts: fatal bootstrap failure');
  process.exit(1);
});

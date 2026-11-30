import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { logger } from '../logger.js';
import { registerQueueForMetrics } from './metrics.js';
import { connection, queuesEnabled } from './redis.js';

export interface SendWhatsAppMessageContext {
  leadId?: string | null;
  email?: string | null;
  skipOptOutCheck?: boolean;
  fromWorker?: boolean;
  /**
   * ONDA-022/P1-01b (PEND-116, compliance de canal): quando `true` E `leadId` está presente,
   * o envio é bloqueado fora da janela comercial do DESTINATÁRIO (09:00–18:00 seg–sex no fuso
   * resolvido por `Lead.customFields.timezone` → UF da `Company` → fallback SP — ver
   * `cadence/domain/businessWindow.ts`). É opt-in por chamada: quem liga a flag é o caller
   * automatizado (cadência, follow-up diário). O contexto inteiro é propagado pela fila, então a
   * trava é reavaliada no momento REAL do disparo, não no enqueue.
   */
  enforceBusinessWindow?: boolean;
  /**
   * PEND-135 (cluster pós-ONDA-022, 56-Luna): consentimento OPT-IN do titular para envios
   * WhatsApp iniciados pela empresa. Quando `true`, o envio é bloqueado se o contato resolvido
   * (por `contactId`/`leadId`/telefone) não tiver `Contact.customFields.whatsappOptIn` ativo —
   * ver `whatsappConsent.service.ts`. Opt-in por chamada, mesmo padrão de `enforceBusinessWindow`.
   */
  requireOptInConsent?: boolean;
}

export const WHATSAPP_COMMAND_QUEUE_NAME = 'whatsapp-command';
export const WHATSAPP_DLQ_QUEUE_NAME = 'whatsapp-messages-dlq';

type BaseCommand = {
  organizationId: string;
  correlationId: string;
};

export type WhatsAppCommand =
  | (BaseCommand & { type: 'connect' })
  | (BaseCommand & { type: 'disconnect' })
  | (BaseCommand & {
      type: 'send';
      number: string;
      text: string;
      buttons?: string[];
      context?: SendWhatsAppMessageContext;
    });

export type WhatsAppCommandInput =
  | { type: 'connect'; organizationId: string; correlationId?: string }
  | { type: 'disconnect'; organizationId: string; correlationId?: string }
  | {
      type: 'send';
      organizationId: string;
      correlationId?: string;
      number: string;
      text: string;
      buttons?: string[];
      context?: SendWhatsAppMessageContext;
    };

export interface WhatsAppDlqEntry {
  originalJobId: string | undefined;
  jobName: string;
  organizationId: string;
  correlationId: string;
  attemptsMade: number;
  reason: 'permanent' | 'max_retries_exceeded';
  errorMessage: string;
  command: WhatsAppCommand;
  failedAt: string;
}

export const whatsappCommandQueue = queuesEnabled
  ? new Queue<WhatsAppCommand>(WHATSAPP_COMMAND_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1_000 },
        removeOnComplete: { age: 60 * 60, count: 1_000 },
        removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
      },
    })
  : null;

export const whatsappDlqQueue = queuesEnabled
  ? new Queue<WhatsAppDlqEntry>(WHATSAPP_DLQ_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { age: 30 * 24 * 60 * 60, count: 5_000 },
        removeOnFail: { age: 30 * 24 * 60 * 60, count: 5_000 },
      },
    })
  : null;

whatsappCommandQueue?.on('error', (err) =>
  logger.error({ err }, 'WhatsApp command queue unavailable'),
);
whatsappDlqQueue?.on('error', (err) => logger.error({ err }, 'WhatsApp DLQ queue unavailable'));
registerQueueForMetrics(WHATSAPP_COMMAND_QUEUE_NAME, whatsappCommandQueue);
registerQueueForMetrics(WHATSAPP_DLQ_QUEUE_NAME, whatsappDlqQueue);

export async function enqueueWhatsAppDlq(entry: WhatsAppDlqEntry): Promise<void> {
  if (!whatsappDlqQueue) return;
  try {
    await whatsappDlqQueue.add('dead-letter', entry, {
      jobId: `dlq:${entry.organizationId}:${entry.originalJobId ?? entry.correlationId}`,
    });
  } catch (err) {
    logger.error(
      { err, originalJobId: entry.originalJobId, organizationId: entry.organizationId },
      'Falha ao enfileirar job na fila whatsapp-messages-dlq',
    );
  }
}

export async function enqueueWhatsAppCommand(
  command: WhatsAppCommandInput,
  idempotencyKey?: string,
): Promise<{ jobId: string; correlationId: string }> {
  if (!whatsappCommandQueue) {
    throw new Error(
      'WhatsApp command broker unavailable: ENABLE_QUEUES=true e REDIS_URL são obrigatórios.',
    );
  }

  const correlationId = command.correlationId || randomUUID();
  const jobId = idempotencyKey
    ? `whatsapp-command:${command.organizationId}:${idempotencyKey}`
    : `whatsapp-command:${command.organizationId}:${correlationId}`;

  const existing = await whatsappCommandQueue.getJob(jobId);
  if (!existing) {
    await whatsappCommandQueue.add(command.type, { ...command, correlationId } as WhatsAppCommand, {
      jobId,
    });
  }
  return { jobId, correlationId };
}

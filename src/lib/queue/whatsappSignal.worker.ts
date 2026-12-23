import { type Job, Queue, Worker } from 'bullmq';
import { analyzeConversation } from '../../features/integrations/whatsapp/conversation-intelligence.service.js';
import { logger } from '../logger.js';
import { isFinalAttempt, recordDeadLetter } from './deadLetter.js';
import { GOVERNED_QUEUE_JOB_OPTIONS } from './jobPolicy.js';
import { recordQueueJobCompleted, registerQueueForMetrics } from './metrics.js';
import { GOVERNED_QUEUE_JOB_OPTIONS } from './jobPolicy.js';
import { connection, queuesEnabled } from './redis.js';
import { TenantConcurrencyLimiter } from './tenantConcurrency.js';

export const WHATSAPP_SIGNAL_QUEUE_NAME = 'whatsapp-conversation-signal';

// Tempo de silêncio antes de ler a conversa: uma troca de mensagens real acontece em rajada (2-3
// respostas em poucos minutos) — analisar a cada mensagem individual gastaria uma chamada de IA por
// mensagem e leria a conversa incompleta a cada vez. Debounce por lead: cada mensagem nova adia a
// análise em vez de disparar mais uma.
const DEBOUNCE_MS = 3 * 60 * 1000;

interface WhatsAppSignalJobData {
  leadId: string;
  organizationId: string;
}

export const whatsappSignalQueue = queuesEnabled
  ? new Queue<WhatsAppSignalJobData>(WHATSAPP_SIGNAL_QUEUE_NAME, {
      connection,
      // Retenção limitada; o produtor mantém attempts:1 explícito (debounce).
      defaultJobOptions: GOVERNED_QUEUE_JOB_OPTIONS,
    })
  : null;
whatsappSignalQueue?.on('error', (err) =>
  logger.warn({ message: err.message }, 'whatsappSignalQueue offline'),
);
registerQueueForMetrics(WHATSAPP_SIGNAL_QUEUE_NAME, whatsappSignalQueue);

/**
 * (Re)agenda a leitura da conversa deste lead, adiando `DEBOUNCE_MS` a partir de agora.
 *
 * Debounce real: se já existe um job pendente (ainda não começou a rodar) para o mesmo lead, ele é
 * removido e substituído por um novo com o atraso resetado — assim uma sequência de mensagens só
 * gera UMA análise, no fim da troca, em vez de uma por mensagem. Um job já "active" (lendo o banco
 * agora) é deixado em paz; se chegar mensagem nova nesse meio-tempo, a próxima chamada agenda outra
 * rodada normalmente.
 */
export async function scheduleConversationAnalysis(
  leadId: string,
  organizationId: string,
): Promise<void> {
  if (!whatsappSignalQueue) return;
  // MEL-21 (Onda 3): organizationId no jobId — leadId não é garantidamente único entre tenants;
  // sem o discriminador, dois tenants com o mesmo leadId deduplicariam a análise um do outro.
  const jobId = `conversation-signal:${organizationId}:${leadId}`;

  try {
    const existing = await whatsappSignalQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'delayed' || state === 'waiting') {
        await existing.remove().catch(() => {});
      }
    }

    try {
      await whatsappSignalQueue.add(
        'analyze-conversation',
        { leadId, organizationId },
        { jobId, delay: DEBOUNCE_MS, removeOnComplete: true, attempts: 1 },
      );
    } catch {
      // Corrida: outra mensagem do mesmo lead agendou entre o getJob e o add.
      // Reagenda uma vez removendo o pendente; se ainda colidir, o catch externo
      // registra best-effort (mensagem já persistida não se perde).
      const raced = await whatsappSignalQueue.getJob(jobId);
      const state = raced ? await raced.getState() : null;
      if (raced && (state === 'delayed' || state === 'waiting')) {
        await raced.remove().catch(() => {});
        await whatsappSignalQueue.add(
          'analyze-conversation',
          { leadId, organizationId },
          { jobId, delay: DEBOUNCE_MS, removeOnComplete: true, attempts: 1 },
        );
      }
    }
  } catch (error: any) {
    // Best-effort: se o Redis estiver indisponível, a mensagem já foi persistida (o que importa
    // não se perde) — só a leitura por IA desta rodada fica pra próxima mensagem.
    logger.warn(
      { err: error, leadId },
      'Não foi possível agendar a análise de conversa do WhatsApp',
    );
  }
}

// Global 3, teto de 2 por tenant (análise de IA por conversa).
const whatsappSignalTenantLimiter = new TenantConcurrencyLimiter(2);

export function createWhatsAppSignalWorker() {
  const worker = new Worker<WhatsAppSignalJobData>(
    WHATSAPP_SIGNAL_QUEUE_NAME,
    async (job: Job<WhatsAppSignalJobData>) =>
      whatsappSignalTenantLimiter.run(job.data.organizationId, async () => {
        await analyzeConversation(job.data.leadId, job.data.organizationId);
      }),
    { connection, concurrency: 3 },
  );

  worker.on('failed', (job, err) => {
    logger.error(
      { err, jobId: job?.id, leadId: job?.data.leadId },
      'Falha ao analisar conversa de WhatsApp',
    );
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: WHATSAPP_SIGNAL_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      organizationId: job.data?.organizationId ?? null,
      attemptsMade: job.attemptsMade,
      error: err,
      data: job.data,
    });
  });

  worker.on('completed', () => recordQueueJobCompleted(WHATSAPP_SIGNAL_QUEUE_NAME));

  return worker;
}

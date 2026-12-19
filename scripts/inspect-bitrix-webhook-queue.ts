/**
 * ONDA-021 T02 — Inspeção READ-ONLY da fila `bitrix-webhook-inbound`.
 *
 * Lista contagens e amostras de jobs (waiting/active/delayed/failed/completed) SEM nenhuma
 * mutação: não faz retry, não remove, não reprocessa. Serve para o inventário de jobs
 * acumulados/órfãos descrito no runbook de recuperação (RELATORIO-T02 da ONDA-021).
 *
 * Uso:
 *   REDIS_URL=redis://... npx tsx scripts/inspect-bitrix-webhook-queue.ts
 *   (opcional) --sample=N  → quantos jobs detalhar por estado (default 20, máx 100)
 *
 * Saída: JSON em stdout com { counts, samples } — pronto para anexar ao relatório.
 */

import { Queue } from 'bullmq';
import Redis from 'ioredis';

const QUEUE_NAME = 'bitrix-webhook-inbound';
const SAMPLE = Math.max(
  1,
  Math.min(
    Math.trunc(
      Number(process.argv.find((a) => a.startsWith('--sample='))?.split('=')[1] ?? 20) || 20,
    ),
    100,
  ),
);

const redisUrl = process.env.REDIS_URL?.trim();
if (!redisUrl) {
  console.error('REDIS_URL não configurada — sem Redis não há fila para inspecionar.');
  process.exit(2);
}

// Cliente dedicado e efêmero: NÃO reutiliza src/lib/queue/redis.ts para não herdar
// side-effects de métricas/health checks do runtime da aplicação.
const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: 1,
  connectTimeout: 10_000,
  retryStrategy: () => null, // falha rápida: script de inspeção não deve ficar reconectando
});

connection.on('error', (err) => {
  console.error(`Redis connection error: ${err.message}`);
});

async function main(): Promise<void> {
  const queue = new Queue(QUEUE_NAME, { connection });
  try {
    const counts = await queue.getJobCounts(
      'waiting',
      'active',
      'delayed',
      'failed',
      'completed',
      'paused',
    );

    const summarize = (jobs: Array<Record<string, unknown>>) =>
      jobs.map((job) => ({
        id: job.id,
        name: job.name,
        timestamp: job.timestamp,
        attemptsMade: job.attemptsMade,
        opts: job.opts ? { attempts: job.opts.attempts, jobId: job.opts.jobId } : undefined,
        // Payload do webhook pode conter PII/segredo de tenant — relatório só lista as
        // chaves presentes, nunca os valores (DEC-02 frente 5, hardening do script).
        dataKeys: job.data && typeof job.data === 'object' ? Object.keys(job.data).sort() : [],
      }));

    const [waiting, active, delayed, failed] = await Promise.all([
      queue.getJobs(['waiting'], 0, SAMPLE - 1, true),
      queue.getJobs(['active'], 0, SAMPLE - 1, true),
      queue.getJobs(['delayed'], 0, SAMPLE - 1, true),
      queue.getJobs(['failed'], 0, SAMPLE - 1, true),
    ]);

    const report = {
      queue: QUEUE_NAME,
      generatedAt: new Date().toISOString(),
      redisUrl: redisUrl!.replace(/\/\/.*@/, '//***@').split('?')[0], // sem credencial/query no relatório
      counts,
      samples: {
        waiting: summarize(waiting as never[]),
        active: summarize(active as never[]),
        delayed: summarize(delayed as never[]),
        failed: summarize(failed as never[]),
      },
      notes: [
        'Somente leitura — nenhum job foi movido, re-tentado ou removido.',
        'Jobs em `failed` já passaram pelo esgotamento de attempts (5) ou foram marcados failed; a DLQ (AuditLog QUEUE_DEAD_LETTER) registra os finais.',
        'jobId = bitrix-webhook-<deliveryFingerprint>: reentregas idênticas do Bitrix colapsam no mesmo job (dedup natural).',
      ],
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await queue.close().catch(() => undefined);
    await connection.quit().catch(() => undefined);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

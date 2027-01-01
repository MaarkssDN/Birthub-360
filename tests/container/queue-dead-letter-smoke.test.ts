import { Queue, Worker } from 'bullmq';
import { Client } from 'pg';
import { GenericContainer, Wait } from 'testcontainers';
import { afterAll, describe, expect, it } from 'vitest';

import { startRedisTestcontainer } from '../helpers/redisTestcontainer.js';

/**
 * B2-16 — smoke real Redis + Postgres da DLQ (Agente 24 — Ivo).
 *
 * Caminho provado ponta a ponta, sem mock: job BullMQ no Redis real falha até
 * esgotar as tentativas (backoff exponencial), o listener de falha final chama
 * `recordDeadLetter` e o registro `QUEUE_DEAD_LETTER` precisa existir no
 * Postgres real, com tenant correto, payload sanitizado e gravação idempotente
 * (segunda chamada com o mesmo failure state não duplica a linha).
 *
 * Opt-in como os demais testes de container: RUN_INFRA_TESTS=1 (CI:
 * `npm run test:containers`). Sem a flag o teste é pulado — e skipped NÃO é
 * verde: a evidência válida é a execução com a flag ligada.
 */

const runContainerTests = process.env.RUN_INFRA_TESTS === '1';
const suite = runContainerTests ? describe : describe.skip;

suite('B2-16 — smoke DLQ Redis + Postgres', () => {
  let stopAll: (() => Promise<void>) | undefined;

  afterAll(async () => {
    await stopAll?.();
  });

  it('falha final do job grava um único QUEUE_DEAD_LETTER idempotente no Postgres', async () => {
    const redis = await startRedisTestcontainer();
    const postgres = await new GenericContainer('postgres:16-alpine')
      .withEnvironment({
        POSTGRES_USER: 'test',
        POSTGRES_PASSWORD: 'test',
        POSTGRES_DB: 'test',
      })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/))
      .start();

    const databaseUrl = `postgresql://test:test@${postgres.getHost()}:${postgres.getMappedPort(5432)}/test`;
    stopAll = async () => {
      await redis.stop();
      await postgres.stop();
    };

    // Tabela mínima compatível com o model AuditLog (prisma/schema.prisma) —
    // o smoke prova o caminho DLQ, não as migrations inteiras.
    const pg = new Client({ connectionString: databaseUrl });
    await pg.connect();
    await pg.query(`
      CREATE TABLE "AuditLog" (
        "id" TEXT PRIMARY KEY,
        "action" TEXT NOT NULL,
        "entity" TEXT NOT NULL,
        "entityId" TEXT,
        "actorId" TEXT,
        "tenantId" TEXT NOT NULL,
        "ipAddress" TEXT,
        "details" TEXT,
        "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // recordDeadLetter usa o prisma singleton, que lê DATABASE_URL na importação.
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = databaseUrl;
    const { recordDeadLetter, isFinalAttempt } = await import(
      '../../src/lib/queue/deadLetter.js'
    );

    const queueName = `dlq-smoke-${Date.now()}`;
    const connection = { url: redis.redisUrl };
    const queue = new Queue(queueName, { connection });
    const organizationId = 'org-smoke-sintetica';

    const recorded = new Promise<void>((resolve, reject) => {
      const worker = new Worker(
        queueName,
        async () => {
          throw new Error('falha sintética do smoke B2-16');
        },
        { connection },
      );
      worker.on('failed', (job, err) => {
        if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
        void recordDeadLetter({
          queue: queueName,
          jobId: job.id,
          jobName: job.name,
          organizationId,
          attemptsMade: job.attemptsMade,
          correlationId: 'corr-smoke',
          error: err,
          data: job.data,
        })
          .then(() => worker.close())
          .then(resolve, reject);
      });
      worker.on('error', reject);
    });

    await queue.add(
      'smoke-job',
      { leadId: 'lead-sintetico', organizationId },
      {
        jobId: 'job-smoke-1',
        attempts: 2,
        backoff: { type: 'exponential', delay: 100 },
      },
    );
    await recorded;
    await queue.close();

    const first = await pg.query(
      `SELECT "tenantId", "details" FROM "AuditLog" WHERE "action" = 'QUEUE_DEAD_LETTER'`,
    );
    expect(first.rowCount).toBe(1);
    expect(first.rows[0].tenantId).toBe(organizationId);
    const details = JSON.parse(first.rows[0].details);
    expect(details.scope).toBe('tenant');
    expect(details.attempts).toBe(2);
    expect(details.reprocessKey).toMatch(/^[a-f0-9]{64}$/);

    // Replay do mesmo failure state: idempotente, continua uma linha só.
    await recordDeadLetter({
      queue: queueName,
      jobId: 'job-smoke-1',
      jobName: 'smoke-job',
      organizationId,
      attemptsMade: 2,
      correlationId: 'corr-smoke',
      error: new Error('falha sintética do smoke B2-16'),
      data: { leadId: 'lead-sintetico', organizationId },
    });
    const second = await pg.query(
      `SELECT COUNT(*)::int AS total FROM "AuditLog" WHERE "action" = 'QUEUE_DEAD_LETTER'`,
    );
    expect(second.rows[0].total).toBe(1);

    await pg.end();
  }, 120_000);
});

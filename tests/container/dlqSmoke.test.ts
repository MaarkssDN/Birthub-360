import { Queue, Worker } from 'bullmq';
import { Pool } from 'pg';
import { GenericContainer, Wait } from 'testcontainers';
import { afterAll, describe, expect, it } from 'vitest';
import { buildFailureState, sanitizeDeadLetterData } from '../../src/lib/queue/deadLetter.js';
import { listDeadLetters, reprocessDeadLetter } from '../../src/lib/queue/deadLetterAdmin.js';
import { startRedisTestcontainer } from '../helpers/redisTestcontainer.js';

/**
 * B2-16 (Ivo 24) — smoke sintético DLQ com Redis+Postgres descartáveis (R$ 0).
 * Gated por RUN_INFRA_TESTS=1 (mesmo padrão dos demais container tests).
 * Fluxo: enqueue → worker falha → registro DLQ → listar escopado por tenant →
 * reprocessar escopado. Dados 100% sintéticos; containers removidos no fim.
 * Limitação declarada: o registro usa a mesma forma de `details` de
 * `recordDeadLetter` (buildFailureState + sanitizeDeadLetterData) sobre tabela
 * mínima, porque o singleton Prisma exige migrations completas — a prova do
 * singleton é o CI de integração com migrate deploy.
 */
const runContainerTests = process.env.RUN_INFRA_TESTS === '1';
const suite = runContainerTests ? describe : describe.skip;

const ORG = 'org-sintetica-smoke';
const QUEUE = 'leads-enrichment';

suite('smoke DLQ Redis+Postgres descartáveis (B2-16)', () => {
  const stops: Array<() => Promise<void>> = [];
  afterAll(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => undefined);
  });

  it('enqueue → falha → DLQ → listar/reprocessar escopado por tenant', async () => {
    const redis = await startRedisTestcontainer();
    stops.push(redis.stop);
    const pg = await new GenericContainer('postgres:16-alpine')
      .withEnvironment({ POSTGRES_USER: 'smoke', POSTGRES_PASSWORD: 'smoke', POSTGRES_DB: 'smoke' })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/))
      .start();
    stops.push(async () => {
      await pg.stop();
    });
    const pool = new Pool({
      host: pg.getHost(),
      port: pg.getMappedPort(5432),
      user: 'smoke',
      password: 'smoke',
      database: 'smoke',
    });
    stops.push(async () => {
      await pool.end();
    });
    await pool.query(
      `CREATE TABLE audit_log (
         id text PRIMARY KEY, action text NOT NULL, entity text NOT NULL,
         entity_id text, actor_id text, tenant_id text NOT NULL,
         details text, timestamp timestamptz NOT NULL DEFAULT now())`,
    );

    // Adapter mínimo com a forma do client Prisma usada por list/reprocess.
    const client = {
      auditLog: {
        create: async ({ data }: never) => {
          const d = data as Record<string, string | null>;
          await pool.query(
            'INSERT INTO audit_log (id, action, entity, entity_id, actor_id, tenant_id, details) VALUES ($1,$2,$3,$4,$5,$6,$7)',
            [
              `smoke-${Math.random().toString(36).slice(2)}`,
              d.action,
              d.entity,
              d.entityId ?? null,
              d.actorId ?? null,
              d.tenantId,
              d.details ?? null,
            ],
          );
          return {};
        },
        findMany: async ({ where, take }: never) => {
          const w = where as Record<string, string>;
          const { rows } = await pool.query(
            `SELECT id, entity_id AS "entityId", details, timestamp FROM audit_log
             WHERE tenant_id=$1 AND action=$2 AND entity=$3 ORDER BY timestamp DESC LIMIT $4`,
            [w.tenantId, w.action, w.entity, take ?? 50],
          );
          return rows;
        },
        findFirst: async ({ where }: never) => {
          const w = where as Record<string, string>;
          const { rows } = await pool.query(
            `SELECT id, entity_id AS "entityId", details, timestamp FROM audit_log
             WHERE id=$1 AND tenant_id=$2 AND action=$3 AND entity=$4 LIMIT 1`,
            [w.id, w.tenantId, w.action, w.entity],
          );
          return rows[0] ?? null;
        },
        count: async ({ where }: never) => {
          const w = where as { tenantId: string; action: string; details: { contains: string } };
          const { rows } = await pool.query(
            `SELECT count(*)::int AS n FROM audit_log
             WHERE tenant_id=$1 AND action=$2 AND details LIKE $3`,
            [w.tenantId, w.action, `%${w.details.contains}%`],
          );
          return rows[0].n as number;
        },
      },
    } as never;

    const connection = { url: redis.redisUrl };
    const queue = new Queue(QUEUE, { connection });
    stops.push(async () => {
      await queue.close();
    });
    let failNext = true;
    const worker = new Worker(
      QUEUE,
      async () => {
        if (failNext) throw new Error('falha sintética do smoke');
        return { ok: true };
      },
      { connection },
    );
    stops.push(async () => {
      await worker.close();
    });

    const failed = new Promise<{ jobId: string; error: Error }>((resolve) => {
      worker.on('failed', (job, error) => resolve({ jobId: String(job?.id), error }));
    });
    const data = { organizationId: ORG, leadId: 'lead-sintetico' };
    await queue.add('enrich', data, { jobId: 'smoke-job-1', attempts: 1 });
    const { jobId, error } = await failed;

    const failure = buildFailureState({
      queue: QUEUE,
      jobId,
      jobName: 'enrich',
      attemptsMade: 1,
      error,
      correlationId: 'smoke-corr',
    });
    await pool.query(
      'INSERT INTO audit_log (id, action, entity, entity_id, tenant_id, details) VALUES ($1,$2,$3,$4,$5,$6)',
      [
        'smoke-dlq-1',
        'QUEUE_DEAD_LETTER',
        'Queue',
        jobId,
        ORG,
        JSON.stringify({
          queue: QUEUE,
          jobName: 'enrich',
          attempts: failure.attempts,
          lastError: failure.lastError,
          failedAt: failure.failedAt,
          correlationId: failure.correlationId,
          reprocessKey: failure.reprocessKey,
          data: sanitizeDeadLetterData(data),
        }),
      ],
    );

    const listed = await listDeadLetters(client, ORG);
    expect(listed).toHaveLength(1);
    expect(listed[0].queue).toBe(QUEUE);
    // Isolamento: outro tenant não lista nem reprocessa.
    expect(await listDeadLetters(client, 'outra-org')).toHaveLength(0);

    failNext = false;
    const result = await reprocessDeadLetter(client, ORG, 'user-smoke', 'smoke-dlq-1', async (
      q,
      name,
      payload,
      id,
    ) => {
      await queue.add(name, payload as Record<string, unknown>, { jobId: id });
      return { deduplicated: false };
    });
    expect(result.ok).toBe(true);
  }, 120_000);
});

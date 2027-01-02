import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Queue, QueueEvents, Worker } from 'bullmq';
import Redis from 'ioredis';
import { RedisStore } from 'rate-limit-redis';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Suíte de prova Valkey (Blueprint 45 — Bento 02, revisão Pina 23).
 * Spec: preparacao/02-23-valkey-suite-prova-spec.md.
 *
 * Prova compatibilidade do Valkey 8.1.13 pinado com BullMQ/ioredis/rate-limit/
 * pub-sub/persistência de restart usando só dados sintéticos. NÃO prova volume
 * Redis 7 existente (R3 do G4, ensaio separado) nem produção.
 *
 * Opt-in como os demais testes de container: RUN_INFRA_TESTS=1. No CI, o job
 * valkey-proof roda este arquivo com anti-skip (skip = vermelho).
 */
const runContainerTests = process.env.RUN_INFRA_TESTS === '1';
const describeContainer = runContainerTests ? describe : describe.skip;

// Mesma imagem pinada do PR #765 (digest conferido na API do Docker Hub).
const VALKEY_IMAGE =
  'valkey/valkey:8.1.13-alpine@sha256:bed06242130285d540e3ab29a3a4128b72a05aeef0753d89320d5c1bd9a3998f';
const VALKEY_PORT = 6379;

const execFileAsync = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(
  fn: () => Promise<T | null | undefined | false>,
  timeoutMs = 20_000,
  intervalMs = 200,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last as T;
    await sleep(intervalMs);
  }
  throw new Error(`waitFor expirou após ${timeoutMs}ms (último valor: ${String(last)})`);
}

describeContainer('Valkey compat (prova Onda 0C)', () => {
  let container: StartedTestContainer;
  let host: string;
  let port: number;
  let password: string;
  let client: Redis;
  const closers: Array<() => Promise<void>> = [];

  const newClient = (opts: Record<string, unknown> = {}) =>
    new Redis({ host, port, password, maxRetriesPerRequest: null, ...opts });

  function makeQueue(name: string) {
    const prefix = `valkey-proof-${randomUUID()}`;
    const queue = new Queue(name, { connection: newClient(), prefix });
    const events = new QueueEvents(name, { connection: newClient(), prefix });
    closers.push(async () => {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await events.close().catch(() => undefined);
      await queue.close().catch(() => undefined);
    });
    return { queue, events, prefix };
  }

  function makeWorker(
    name: string,
    prefix: string,
    processor: (job: { id?: string; data: Record<string, unknown> }) => Promise<unknown>,
    opts: Record<string, unknown> = {},
  ) {
    const worker = new Worker(name, processor as never, {
      connection: newClient(),
      prefix,
      ...opts,
    });
    closers.push(async () => {
      await worker.close(true).catch(() => undefined);
    });
    return worker;
  }

  beforeAll(async () => {
    password = randomUUID();
    container = await new GenericContainer(VALKEY_IMAGE)
      .withExposedPorts(VALKEY_PORT)
      // Paridade com o compose (correção Pina): só requirepass; persistência
      // é o RDB padrão da imagem, sem appendonly. R-P6/R-P7 fazem BGSAVE
      // antes do restart, como a troca real faria.
      .withCommand(['valkey-server', '--requirepass', password])
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start();
    host = container.getHost();
    port = container.getMappedPort(VALKEY_PORT);
    client = newClient({ maxRetriesPerRequest: 1 });
    await client.ping();
  }, 120_000);

  afterAll(async () => {
    for (const close of closers.reverse()) await close().catch(() => undefined);
    client?.disconnect();
    await container?.stop().catch(() => undefined);
  }, 60_000);

  it('base: conexão, PING e valkey_version 8.1.x', async () => {
    expect(await client.ping()).toBe('PONG');
    const info = await client.info('server');
    expect(info).toMatch(/valkey_version:8\.1\./);
  });

  it('base: BullMQ enqueue→process, delayed e QueueEvents', async () => {
    const name = `proof-basic-${randomUUID()}`;
    const { queue, events, prefix } = makeQueue(name);
    const processed: string[] = [];
    makeWorker(name, prefix, async (job) => {
      processed.push(String(job.data.tag));
      return 'ok';
    });
    const completed = new Promise<string>((resolveCompleted) => {
      events.on('completed', ({ jobId }) => resolveCompleted(jobId));
    });

    const job = await queue.add('tag', { tag: 'imediato' });
    await waitFor(async () => processed.includes('imediato'));
    expect(await completed).toBe(job.id);

    const delayedAt = Date.now();
    await queue.add('tag', { tag: 'atrasado' }, { delay: 1500 });
    await sleep(500);
    expect(processed).not.toContain('atrasado');
    await waitFor(async () => processed.includes('atrasado'));
    expect(Date.now() - delayedAt).toBeGreaterThanOrEqual(1400);
  }, 60_000);

  it('base: CONFIG registrado como a imagem/compose sobe (sem appendonly)', async () => {
    const appendonly = await client.config('GET', 'appendonly');
    expect(appendonly[1]).toBe('no');
    const save = await client.config('GET', 'save');
    expect(String(save[1]).length).toBeGreaterThan(0);
    const policy = await client.config('GET', 'maxmemory-policy');
    expect(typeof policy[1]).toBe('string');
  });

  it('R-P1: DLQ grava AuditLog só na tentativa final (fiação real)', async () => {
    const databaseUrl = process.env.DATABASE_URL ?? '';
    if (!databaseUrl.includes('_test')) {
      throw new Error(
        'R-P1 exige DATABASE_URL de banco _test (service do job valkey-proof); ausência é falha, não skip.',
      );
    }
    const { recordDeadLetter, isFinalAttempt } = await import(
      '../../src/lib/queue/deadLetter.js'
    );
    const { prisma } = await import('../../src/lib/prisma.js');

    const name = `proof-dlq-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    const countsAfterFailure: number[] = [];
    const worker = makeWorker(name, prefix, async () => {
      throw new Error('falha sintética da prova Valkey');
    });
    worker.on('failed', (job, err) => {
      void (async () => {
        // Contagem ANTES de gravar, com backoff de 2s: a intermediária não
        // corre com a final (race apontada pela Pina).
        countsAfterFailure.push(
          await prisma.auditLog.count({
            where: { action: 'QUEUE_DEAD_LETTER', entityId: job?.id ?? '' },
          }),
        );
        if (job && isFinalAttempt(job.attemptsMade, job.opts.attempts)) {
          await recordDeadLetter({
            queue: name,
            jobId: job.id,
            jobName: job.name,
            organizationId: 'valkey-proof-org',
            attemptsMade: job.attemptsMade,
            error: err,
            data: job.data,
          });
        }
      })();
    });

    const job = await queue.add(
      'sempre-falha',
      { synthetic: true },
      { attempts: 2, backoff: { type: 'fixed', delay: 2000 } },
    );
    const rows = await waitFor(async () => {
      const found = await prisma.auditLog.findMany({
        where: { action: 'QUEUE_DEAD_LETTER', entityId: job.id ?? '' },
      });
      return found.length > 0 ? found : null;
    });
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details ?? '{}') as Record<string, unknown>;
    expect(details.queue).toBe(name);
    expect(details.attempts).toBe(2);
    expect(typeof details.reprocessKey).toBe('string');
    expect((details.reprocessKey as string).length).toBe(64);
    // Tentativa intermediária não gravou: contagens pré-gravação dos dois
    // handlers são 0 (a linha só nasce no recordDeadLetter da final).
    await waitFor(async () => countsAfterFailure.length >= 2);
    expect(countsAfterFailure).toEqual([0, 0]);

    const failed = await queue.getFailed();
    expect(failed).toHaveLength(1);
    expect(failed[0].attemptsMade).toBe(2);
    await prisma.auditLog.deleteMany({ where: { entityId: job.id ?? '' } });
  }, 90_000);

  it('R-P2: job scheduler não duplica, gera e para ao remover', async () => {
    const name = `proof-sched-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    let runs = 0;
    makeWorker(name, prefix, async () => {
      runs += 1;
      return runs;
    });

    await queue.upsertJobScheduler('proof-every', { every: 1000 }, { name: 'tick' });
    await queue.upsertJobScheduler('proof-every', { every: 1000 }, { name: 'tick' });
    const schedulers = await queue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);

    await waitFor(async () => runs >= 1);
    expect(await queue.removeJobScheduler('proof-every')).toBe(true);
    expect(await queue.getJobSchedulers()).toHaveLength(0);
    const runsAtRemove = runs;
    await sleep(2500);
    expect(runs).toBeLessThanOrEqual(runsAtRemove + 1);
  }, 60_000);

  it('R-P3: dedup por jobId em waiting, após completar e fora da janela', async () => {
    const name = `proof-dedup-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    const jobId = `dedup-${randomUUID()}`;

    const first = await queue.add('x', { n: 1 }, { jobId });
    const second = await queue.add('x', { n: 2 }, { jobId });
    expect(second.id).toBe(first.id);
    expect((await queue.getJobCounts()).waiting).toBe(1);

    makeWorker(name, prefix, async () => 'ok');
    await waitFor(async () => (await queue.getJobCounts()).completed >= 1);

    // Dentro da janela removeOnComplete (idade), mesmo jobId segue deduplicado.
    const third = await queue.add(
      'x',
      { n: 3 },
      { jobId, removeOnComplete: { age: 1 } },
    );
    expect(third.id).toBe(first.id);

    // Fora da janela o jobId volta a ser aceito (fronteira do comportamento).
    await sleep(1500);
    await queue.clean(0, 100, 'completed');
    const fourth = await queue.add('x', { n: 4 }, { jobId });
    expect(fourth.id).toBe(jobId);
    await waitFor(async () => (await queue.getJobCounts()).completed >= 1);
  }, 60_000);

  it('R-P4: stalled recupera após matar worker; efeito idempotente conta 1', async () => {
    const name = `proof-stalled-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    const effectKey = `valkey-proof:effect:${randomUUID()}`;

    const hanging = makeWorker(
      name,
      prefix,
      async () => {
        await client.set(effectKey, '1', 'NX');
        await sleep(60_000);
        return 'nunca';
      },
      { lockDuration: 1000, stalledInterval: 500, maxStalledCount: 2 },
    );
    const job = await queue.add('trava', {});
    await waitFor(async () => (await client.get(effectKey)) === '1');
    await hanging.close(true); // mata sem close gracioso do job em andamento

    let completions = 0;
    makeWorker(
      name,
      prefix,
      async () => {
        const set = await client.set(effectKey, '1', 'NX');
        if (set === 'OK') completions += 100; // efeito duplicado seria visível
        completions += 1;
        return 'recuperado';
      },
      { lockDuration: 1000, stalledInterval: 500, maxStalledCount: 2 },
    );

    await waitFor(async () => {
      const current = await queue.getJob(job.id ?? '');
      return current && (await current.getState()) === 'completed' ? current : null;
    }, 30_000);
    expect(completions).toBe(1);
    await client.del(effectKey);
  }, 90_000);

  it('R-P5: pub/sub entre conexões duplicadas', async () => {
    const channel = `valkey-proof:${randomUUID()}`;
    const subscriber = newClient();
    const publisher = newClient();
    closers.push(async () => {
      subscriber.disconnect();
      publisher.disconnect();
    });
    const received: string[] = [];
    subscriber.on('message', (_ch, message) => received.push(message));
    await subscriber.subscribe(channel);
    await publisher.publish(channel, 'sintetico');
    await waitFor(async () => received.includes('sintetico'));
    await subscriber.unsubscribe(channel);
    await publisher.publish(channel, 'depois-unsubscribe');
    await sleep(500);
    expect(received).not.toContain('depois-unsubscribe');
  }, 60_000);

  it('R-P6: pause + drenagem + snapshot de contagens sobrevive a restart', async () => {
    const name = `proof-drain-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    makeWorker(name, prefix, async () => {
      await sleep(300);
      return 'ok';
    });
    await queue.add('a', {});
    await queue.add('b', {}, { delay: 60_000 });
    await waitFor(async () => (await queue.getJobCounts()).completed >= 1);

    await queue.pause();
    const before = await queue.getJobCounts();
    const schedulersBefore = await queue.getJobSchedulersCount();
    expect(before.delayed).toBe(1);
    expect(before.active).toBe(0);

    await client.bgsave();
    await sleep(500);
    await container.restart();
    await waitFor(async () => {
      try {
        return (await client.ping()) === 'PONG';
      } catch {
        return false;
      }
    }, 30_000);

    const after = await waitFor(async () => {
      const counts = await queue.getJobCounts().catch(() => null);
      return counts && counts.delayed === before.delayed ? counts : null;
    }, 30_000);
    expect(after.completed).toBe(before.completed);
    expect(await queue.getJobSchedulersCount()).toBe(schedulersBefore);
    await queue.resume();
  }, 120_000);

  it('R-P7: waiting/delayed/failed/scheduler/wa-auth sobrevivem a restart', async () => {
    const name = `proof-persist-${randomUUID()}`;
    const { queue, prefix } = makeQueue(name);
    await queue.pause();
    await queue.add('waiting', {});
    await queue.add('delayed', {}, { delay: 60_000 });
    await queue.upsertJobScheduler('proof-persist-every', { every: 60_000 }, { name: 'tick' });
    const waKey = `wa-auth:valkey-proof:${randomUUID()}`;
    await client.set(waKey, 'sintetico');

    const failingName = `proof-persist-fail-${randomUUID()}`;
    const failing = makeQueue(failingName);
    makeWorker(failingName, failing.prefix, async () => {
      throw new Error('falha sintética persistência');
    });
    await failing.queue.add('f', {}, { attempts: 1 });
    await waitFor(async () => (await failing.queue.getJobCounts()).failed >= 1);

    await client.bgsave();
    await sleep(500);
    await container.restart();
    await waitFor(async () => {
      try {
        return (await client.ping()) === 'PONG';
      } catch {
        return false;
      }
    }, 30_000);

    const counts = await waitFor(async () => {
      const c = await queue.getJobCounts().catch(() => null);
      return c && c.waiting >= 1 && c.delayed >= 1 ? c : null;
    }, 30_000);
    expect(counts.waiting).toBeGreaterThanOrEqual(1);
    expect(await queue.getJobSchedulers()).toHaveLength(1);
    expect((await failing.queue.getJobCounts()).failed).toBe(1);
    expect(await client.get(waKey)).toBe('sintetico');
    await client.del(waKey);
    await queue.resume();
    void prefix;
  }, 120_000);

  it('extra: rate-limit-redis Lua incrementa e janela expira', async () => {
    const store = new RedisStore({
      prefix: `valkey-proof-rl:${randomUUID()}:`,
      sendCommand: (...args: string[]) =>
        client.call(args[0], ...args.slice(1)) as Promise<never>,
    });
    await store.init?.({ windowMs: 1000 } as never);
    const key = 'cliente-sintetico';
    expect((await store.increment(key)).totalHits).toBe(1);
    expect((await store.increment(key)).totalHits).toBe(2);
    await sleep(1200);
    expect((await store.increment(key)).totalHits).toBe(1);
    await store.resetKey(key);
  }, 60_000);

  it('extra: auth WhatsApp cifrado roundtrip + legado sem enc:v1:', async () => {
    process.env.CREDENTIALS_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
    const { useRedisAuthState } = await import(
      '../../src/features/integrations/whatsapp/useRedisAuthState.js'
    );
    const org = `valkey-proof-${randomUUID()}`;

    // Legado em texto puro (sem enc:v1:) continua legível.
    await client.set(`wa-auth:${org}:creds`, JSON.stringify({ registered: false }));
    const legacy = await useRedisAuthState(client, org);
    expect(legacy.state.creds.registered).toBe(false);

    // saveCreds re-cifra; leitura seguinte volta íntegra.
    await legacy.saveCreds();
    const raw = await client.get(`wa-auth:${org}:creds`);
    expect(raw?.startsWith('enc:v1:')).toBe(true);
    const reread = await useRedisAuthState(client, org);
    expect(reread.state.creds.registered).toBe(false);
    await client.del(`wa-auth:${org}:creds`);
  }, 60_000);

  it('extra: guard de senha em subprocesso — um erro de auth, sem tempestade', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'valkey-proof-guard-'));
    const script = join(dir, 'guard.mts');
    const redisModule = resolve('src/lib/queue/redis.ts');
    writeFileSync(
      script,
      [
        `const mod = await import(${JSON.stringify(redisModule)});`,
        'await new Promise((r) => setTimeout(r, 3000));',
        'mod.connection.disconnect();',
        'mod.rateLimiterConnection.disconnect();',
        'mod.cacheConnection.disconnect();',
        "console.log('GUARD_DONE');",
        'process.exit(0);',
      ].join('\n'),
    );
    const { stdout, stderr } = await execFileAsync(
      resolve('node_modules/.bin/tsx'),
      [script],
      {
        timeout: 30_000,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_URL:
            process.env.DATABASE_URL ??
            'postgresql://prospector:ci@localhost:5434/prospectordb_test?schema=public',
          REDIS_URL: `redis://:${randomUUID()}@${host}:${port}`,
          ENABLE_QUEUES: 'true',
        },
      },
    );
    const output = `${stdout}\n${stderr}`;
    expect(output).toContain('GUARD_DONE');
    const authLines = output
      .split('\n')
      .filter((line) => line.includes('rejeitou a autenticação'));
    // Duas conexões habilitadas (bullmq + cache), cada guard loga uma vez
    // e para de reconectar — sem tempestade (correção Pina).
    expect(authLines).toHaveLength(2);
  }, 60_000);
});

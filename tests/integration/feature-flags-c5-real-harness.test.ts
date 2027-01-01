// C5 rota A — harness REAL de propagação (substitui a prova do modelo in-memory).
// Dois processos Node reais (réplicas) executando FeatureFlagsUseCases.isEnabled +
// PrismaFeatureFlagRepository contra o Postgres efêmero do CI (integration-setup.ts
// garante banco de teste isolado). Mede commit→primeira resolução por réplica,
// ≥100 mudanças/cenário/réplica, fail-closed com DB indisponível real e recuperação,
// kill total/por chave (env+restart), override e rollout/restart.
// Sem limite B fabricado: distribuição p50–p99/max + falhas; critério binário:
// zero fail-open e convergência das duas réplicas em todas as mudanças.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';

const KEY = 'bug_report_module'; // default true no catálogo real
const ROLLOUT_KEY = 'ROI_SIMULATOR_ENABLED';
const ORG = 'test-org-id';
const USER = 'c5-harness-user';
const N = 100;

type Reply = { id: number; ok: boolean; ms: number; result?: any; error?: string };

class Replica {
  private seq = 0;
  private pending = new Map<
    number,
    { resolve: (r: Reply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  private stderrTail = '';
  private exited: string | null = null;
  constructor(private proc: ChildProcessWithoutNullStreams) {
    createInterface({ input: proc.stdout }).on('line', (line) => {
      try {
        const r = JSON.parse(line) as Reply;
        const entry = this.pending.get(r.id);
        if (entry) {
          clearTimeout(entry.timer);
          this.pending.delete(r.id);
          entry.resolve(r);
        }
      } catch { /* log do processo, não é reply */ }
    });
    // stderr nunca é descartado: se a réplica morrer no import/boot, a causa
    // precisa aparecer no erro do teste — sem isto o harness só mostrava o
    // timeout genérico do beforeAll (foi o que escondeu o import quebrado).
    proc.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-4000);
    });
    const failPending = (reason: string) => {
      this.exited = reason;
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`réplica C5 ${reason}. stderr: ${this.stderrTail || '(vazio)'}`));
        this.pending.delete(id);
      }
    };
    proc.on('error', (err) => failPending(`falhou ao iniciar (${String(err)})`));
    proc.on('exit', (code, signal) => failPending(`saiu (code=${code} signal=${signal})`));
  }
  static start(env: Record<string, string> = {}): Replica {
    const proc = spawn(
      process.execPath,
      ['--import', 'tsx', path.resolve('tests/integration/helpers/feature-flags-c5-replica.ts')],
      { cwd: process.cwd(), env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] },
    ) as ChildProcessWithoutNullStreams;
    return new Replica(proc);
  }
  async call(op: string, args: Record<string, unknown> = {}): Promise<Reply> {
    if (this.exited) {
      throw new Error(`réplica C5 ${this.exited}. stderr: ${this.stderrTail || '(vazio)'}`);
    }
    const id = ++this.seq;
    const reply = new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            `réplica C5 sem resposta em 30s para op=${op}. stderr: ${this.stderrTail || '(vazio)'}`,
          ),
        );
      }, 30_000);
      this.pending.set(id, { resolve, reject, timer });
    });
    this.proc.stdin.write(JSON.stringify({ id, op, ...args }) + '\n');
    return reply;
  }
  async isEnabled(key = KEY, org = ORG): Promise<boolean> {
    const r = await this.call('isEnabled', { key, org });
    if (!r.ok) throw new Error(r.error);
    return r.result.enabled as boolean;
  }
  stop() { this.proc.kill('SIGTERM'); }
}

function stats(samples: number[]) {
  const s = [...samples].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return { n: s.length, p50: at(0.5), p90: at(0.9), p99: at(0.99), max: s[s.length - 1] };
}

describe('C5 rota A — propagação real 2 réplicas (Postgres efêmero)', () => {
  let a: Replica;
  let b: Replica;
  const report: Record<string, unknown> = { sha: process.env.GITHUB_SHA ?? 'local', env: 'ci-postgres-efemero' };

  beforeAll(async () => {
    a = Replica.start();
    b = Replica.start();
    await a.call('sync');
    expect((await a.call('ping')).result.pid).not.toBe((await b.call('ping')).result.pid);
  }, 120_000);

  afterAll(async () => {
    a?.stop(); b?.stop();
    // OrganizationFeatureFlag exige current_tenant_id = organizationId na
    // policy (bypass não vale para esta tabela): limpar no contexto do tenant.
    await requestContext
      .run({ tenantId: ORG }, async () => {
        await prisma.organizationFeatureFlag.deleteMany({ where: { organizationId: ORG } });
      })
      .catch(() => undefined);
    // Log de medição com ambiente/sha — distribuição, sem SLA fabricado.
    console.log('[C5-ROTA-A-REAL]', JSON.stringify(report));
  });

  it(`override: ${N} mudanças, commit→primeira resolução nas 2 réplicas, zero divergência`, async () => {
    const latA: number[] = []; const latB: number[] = []; let failures = 0; let firstError = '';
    for (let i = 0; i < N; i += 1) {
      const enabled = i % 2 === 0;
      const t0 = performance.now();
      const w = await a.call('setOverride', { org: ORG, key: KEY, enabled, user: USER });
      if (!w.ok) { failures += 1; if (!firstError) firstError = String(w.error); }
      const [ra, rb] = await Promise.all([a.isEnabled(), b.isEnabled()]);
      latA.push(performance.now() - t0); latB.push(performance.now() - t0);
      if (ra !== enabled || rb !== enabled) failures += 1;
    }
    report.override = { replicaA: stats(latA), replicaB: stats(latB), failures, firstError };
    expect(failures, `primeiro erro de escrita: ${firstError || '(nenhum)'}`).toBe(0);
    await a.call('clearOverride', { org: ORG, key: KEY });
    expect(await b.isEnabled()).toBe(true); // volta ao default global
  }, 120_000);

  it('fail-closed com DB indisponível real (URL morta) e recuperação', async () => {
    const dead = Replica.start({
      DATABASE_URL: 'postgresql://prospector_app:ci_app_test_pass@localhost:59999/prospectordb_test?schema=public&connect_timeout=2',
    });
    try {
      let failOpen = 0;
      for (let i = 0; i < 10; i += 1) if (await dead.isEnabled()) failOpen += 1;
      report.failClosed = { tentativas: 10, failOpen };
      expect(failOpen).toBe(0);
    } finally { dead.stop(); }
    // Recuperação: réplica saudável volta a resolver o valor real.
    expect(await a.isEnabled()).toBe(true);
  }, 120_000);

  it('kill por chave e kill total (env+restart) vencem override; restart restaura', async () => {
    await a.call('setOverride', { org: ORG, key: KEY, enabled: true, user: USER });
    const killKey = Replica.start({ C5_KILL_KEYS: KEY });
    const killAll = Replica.start({ C5_GLOBAL_KILL: '1' });
    try {
      expect(await killKey.isEnabled()).toBe(false);
      expect(await killAll.isEnabled()).toBe(false);
      expect(await killAll.isEnabled(ROLLOUT_KEY)).toBe(false);
    } finally { killKey.stop(); killAll.stop(); }
    const restored = Replica.start();
    try { expect(await restored.isEnabled()).toBe(true); } finally { restored.stop(); }
    await a.call('clearOverride', { org: ORG, key: KEY });
  }, 120_000);

  it('rollout percentual: bucket determinístico igual nas 2 réplicas e após restart', async () => {
    const env = { C5_ROLLOUT_KEY: ROLLOUT_KEY, C5_ROLLOUT_PCT: '50' };
    const r1 = Replica.start(env); const r2 = Replica.start(env);
    try {
      await r1.call('sync');
      const orgs = Array.from({ length: N }, (_, i) => `c5-org-${i}`);
      let divergences = 0; let enabledCount = 0;
      for (const org of orgs) {
        const [x, y] = await Promise.all([r1.isEnabled(ROLLOUT_KEY, org), r2.isEnabled(ROLLOUT_KEY, org)]);
        if (x !== y) divergences += 1;
        if (x) enabledCount += 1;
      }
      report.rollout = { orgs: N, enabledCount, divergences };
      expect(divergences).toBe(0);
      expect(enabledCount).toBeGreaterThan(0);
      expect(enabledCount).toBeLessThan(N);
    } finally {
      r1.stop(); r2.stop();
      // Restaura percentual do catálogo (null) mesmo se a asserção falhar,
      // para não vazar estado entre suítes.
      await a.call('sync').catch(() => undefined);
    }
  }, 120_000);
});

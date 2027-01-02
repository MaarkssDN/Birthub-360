// C5 rota A — réplica real (processo Node filho) para o harness de propagação.
// Usa o domínio real: FeatureFlagsUseCases (resolve/isEnabled) + PrismaFeatureFlagRepository
// contra o Postgres efêmero do CI. Protocolo: 1 JSON por linha em stdin/stdout.
// Env: C5_KILL_KEYS (csv), C5_GLOBAL_KILL=1 — kill-switch é env+restart por desenho.
import { createInterface } from 'node:readline';
// Este helper vive em tests/integration/helpers/ (um nível abaixo dos testes de
// integração): a raiz do repo fica três níveis acima — '../../../src/...'.
// Com '../../src/...' o processo filho morria no import (tests/src inexistente)
// e o harness só enxergava o timeout do beforeAll, sem a causa.
import { FeatureFlagsUseCases } from '../../../src/features/feature-flags/application/FeatureFlagsUseCases';
import { PrismaFeatureFlagRepository } from '../../../src/features/feature-flags/infra/PrismaFeatureFlagRepository';
import { FEATURE_FLAG_REGISTRY } from '../../../src/features/feature-flags/domain/FeatureFlag';
import { prisma } from '../../../src/lib/prisma';
import { requestContext } from '../../../src/lib/async-context';

const killKeys = (process.env.C5_KILL_KEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const globalKill = process.env.C5_GLOBAL_KILL === '1';
// Registry real + percentual de rollout injetado só neste processo de medição para a
// chave de rollout (catálogo de produção não tem percentual hoje; precedência é a real).
const rolloutKey = process.env.C5_ROLLOUT_KEY ?? '';
const rolloutPct = Number(process.env.C5_ROLLOUT_PCT ?? 'NaN');
const registry = FEATURE_FLAG_REGISTRY.map((f) =>
  f.key === rolloutKey && Number.isFinite(rolloutPct) ? { ...f, rolloutPercentage: rolloutPct } : f,
);
const useCases = new FeatureFlagsUseCases(
  new PrismaFeatureFlagRepository(),
  killKeys,
  registry,
  globalKill,
);

type Cmd = { id: number; op: string; key?: string; org?: string; enabled?: boolean; user?: string };

async function handle(cmd: Cmd): Promise<unknown> {
  // Contexto igual ao caminho real de produção: tenantId da organização da
  // operação + bypass só para o catálogo global FeatureFlag (allowlist).
  // OrganizationFeatureFlag NÃO está no allowlist de bypass: a policy exige
  // app.current_tenant_id = organizationId — só com bypassRls (tenant vazio)
  // o upsert do override viola a RLS e a leitura do override volta invisível,
  // resolvendo sempre o default (failures=150 no CI: 100 writes + 50 divergências).
  return requestContext.run({ bypassRls: true, tenantId: cmd.org }, async () => {
    switch (cmd.op) {
      case 'ping':
        return { pid: process.pid, epoch: useCases.getObservabilitySnapshot().configEpoch };
      case 'sync':
        await useCases.syncRegistry();
        return { ok: true };
      case 'isEnabled':
        return { enabled: await useCases.isEnabled(cmd.key!, cmd.org!) };
      case 'setOverride':
        return useCases.setOverrideForOrganization(cmd.org!, cmd.key!, cmd.enabled!, cmd.user!);
      case 'clearOverride':
        return useCases.clearOverrideForOrganization(cmd.org!, cmd.key!);
      case 'list':
        return useCases.listResolvedForOrganization(cmd.org!);
      default:
        throw new Error(`op desconhecida: ${cmd.op}`);
    }
  });
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  const cmd = JSON.parse(line) as Cmd;
  const t0 = performance.now();
  try {
    const result = await handle(cmd);
    process.stdout.write(JSON.stringify({ id: cmd.id, ok: true, ms: performance.now() - t0, result }) + '\n');
  } catch (error) {
    process.stdout.write(
      JSON.stringify({ id: cmd.id, ok: false, ms: performance.now() - t0, error: String(error) }) + '\n',
    );
  }
});
process.on('SIGTERM', async () => {
  await prisma.$disconnect().catch(() => undefined);
  process.exit(0);
});

import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { prisma } from '@/lib/prisma.js';
import { withTimeout } from '@/lib/http.js';

export function healthHandler(_req: Request, res: Response) {
  return res.status(200).json({ status: 'ok' });
}

export function liveHandler(_req: Request, res: Response) {
  return res.status(200).json({ status: 'ok' });
}

export interface PlatformHealthResult {
  ready: boolean;
  checks: Record<string, 'ok' | 'error'>;
}

// Extracted so the exact same real check (Postgres + Redis, no fabricated value) backs both the
// HTTP endpoint (GET /api/ready) and the periodic SLA sampler in `src/services/slaScheduler.ts` —
// see `.agents/handoffs/onda-4/10-para-02-sla-telemetria-overview.md`. Any change to what "ready"
// means only needs to happen here once.
export async function checkPlatformHealth(redisClient: Redis): Promise<PlatformHealthResult> {
  const checks: Record<string, 'ok' | 'error'> = { database: 'error', redis: 'error' };

  // Probes em paralelo com teto: dependência pendurada vira 'error' em 2,5s, não trava o
  // readiness nem o amostrador de SLA que compartilha esta função.
  // Statement legado mantido idêntico (baseline no-prisma-tx-escape); o teto envolve a promise.
  const dbProbe = (async () => {
    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    await prisma.$queryRaw`SELECT 1`;
  })();
  const [dbResult, redisResult] = await Promise.allSettled([
    withTimeout(dbProbe, 2_500),
    withTimeout(redisClient.ping(), 2_500),
  ]);
  checks.database = dbResult.status === 'fulfilled' ? 'ok' : 'error';
  checks.redis =
    redisResult.status === 'fulfilled' && redisResult.value === 'PONG' ? 'ok' : 'error';

  const ready = Object.values(checks).every((v) => v === 'ok');
  return { ready, checks };
}

export function makeReadyHandler(redisClient: Redis) {
  return async (_req: Request, res: Response) => {
    const { ready, checks } = await checkPlatformHealth(redisClient);
    return res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', checks });
  };
}

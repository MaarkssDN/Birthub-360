import type { Express, Request, Response } from 'express';
import { env } from '../config/env.js';
import { circuitGuard, getCircuitHealthSnapshot } from '../lib/circuitGuard.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { connection, queuesEnabled } from '../lib/queue/redis.js';
import { withTimeout } from '../lib/http.js';

// Teto por probe de readiness: sem ele, DB pendurado (pool com connectionTimeout de 30s) ou
// ping Redis enfileirado seguram /health/ready justamente quando a dependência está doente
// (AUDIT-RECUPERACAO-20261215). Probes rodam em paralelo sob o mesmo teto.
export const READINESS_PROBE_TIMEOUT_MS = 2_500;

export function handleLiveness(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    version: env.BUILD_VERSION,
    commit: env.COMMIT_SHA,
    timestamp: new Date().toISOString(),
  });
}

export async function handleReadiness(_req: Request, res: Response): Promise<void> {
  const dependencies: Record<string, string> = {};
  let isReady = true;

  const storageEndpoint = process.env.STORAGE_ENDPOINT || process.env.MINIO_ENDPOINT;
  const [dbResult, redisResult, storageResult] = await Promise.allSettled([
    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    withTimeout(prisma.$queryRaw`SELECT 1`, READINESS_PROBE_TIMEOUT_MS),
    queuesEnabled
      ? withTimeout(connection.ping(), READINESS_PROBE_TIMEOUT_MS)
      : Promise.resolve(null),
    // Storage em paralelo com os demais probes: sequencial somava outro teto de 2,5s
    // ao readiness justamente no cenário de dependência doente.
    storageEndpoint
      ? fetch(storageEndpoint, {
          method: 'HEAD',
          signal: AbortSignal.timeout(READINESS_PROBE_TIMEOUT_MS),
        })
      : Promise.resolve(null),
  ]);

  if (dbResult.status === 'fulfilled') {
    dependencies.database = 'connected';
    circuitGuard.recordSuccess('database');
  } else {
    logger.error({ err: dbResult.reason }, 'Readiness: Database probe failed');
    dependencies.database = 'unavailable';
    circuitGuard.recordFailure('database', dbResult.reason);
    isReady = false;
  }

  if (!queuesEnabled) {
    dependencies.redis = 'disabled';
  } else if (redisResult.status === 'fulfilled') {
    dependencies.redis = 'connected';
    circuitGuard.recordSuccess('redis');
  } else {
    logger.error({ err: redisResult.reason }, 'Readiness: Redis probe failed');
    dependencies.redis = 'unavailable';
    circuitGuard.recordFailure('redis', redisResult.reason);
    isReady = false;
  }

  // Storage é sondado de verdade (HEAD curto no endpoint): 'configured' por env não
  // prova alcance. Falha de storage degrada, mas não derruba o readiness (dependência
  // secundária — tráfego principal continua atendido).
  let degraded = false;
  if (!storageEndpoint) {
    dependencies.storage = 'unconfigured';
  } else if (
    storageResult.status === 'fulfilled' &&
    storageResult.value !== null &&
    storageResult.value.status < 500
  ) {
    // 4xx (ex.: 403 sem assinatura) prova alcance; 5xx é storage doente, não 'connected'.
    dependencies.storage = 'connected';
  } else {
    logger.error(
      {
        err: storageResult.status === 'rejected' ? storageResult.reason : undefined,
        status: storageResult.status === 'fulfilled' ? storageResult.value?.status : undefined,
      },
      'Readiness: Storage probe failed',
    );
    dependencies.storage = 'unavailable';
    degraded = true;
  }

  const circuits = getCircuitHealthSnapshot();
  // Circuito aberto = degradação explícita no status, sem tirar a instância do
  // balanceador por integração secundária fora do ar.
  if (Object.values(circuits).some((c) => c.state === 'OPEN')) degraded = true;

  if (isReady) {
    res.status(200).json({
      status: degraded ? 'degraded' : 'ok',
      dependencies,
      circuits,
      version: env.BUILD_VERSION,
      commit: env.COMMIT_SHA,
      timestamp: new Date().toISOString(),
    });
  } else {
    res.status(503).json({
      status: 'error',
      message: 'One or more critical dependencies unavailable',
      dependencies,
      circuits,
      version: env.BUILD_VERSION,
      commit: env.COMMIT_SHA,
      timestamp: new Date().toISOString(),
    });
  }
}

export function handleVersion(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    version: env.BUILD_VERSION,
    commit: env.COMMIT_SHA,
    deployedAt: env.DEPLOY_TIMESTAMP,
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Health checks e correlação de versão consumidos pelo orquestrador de deploy/SRE
 * (liveness = processo está de pé; readiness = processo atende tráfego; version = metadata de release).
 */
export function mountHealthChecks(app: Express): void {
  app.get('/health/live', handleLiveness);
  app.get('/healthz', handleLiveness);
  app.get('/health/ready', handleReadiness);
  app.get('/readyz', handleReadiness);
  app.get('/health/version', handleVersion);
  app.get('/version', handleVersion);
}

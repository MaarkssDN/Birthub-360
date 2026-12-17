import './src/lib/telemetry/otel.ts'; // Precisa ser avaliado antes de qualquer modulo instrumentado (ex.: express, que carrega http internamente) para o HttpInstrumentation cobrir os requires abaixo.
import { initTracing } from './src/lib/tracing.js';
import * as SentryNode from '@sentry/node';

// Inicializa o Sentry Node (servidor) diretamente aqui, sem passar pelo
// src/lib/monitoring/sentry.ts — que agora é exclusivo do browser (React).
const _sentryDsn = process.env.SENTRY_DSN;
if (_sentryDsn) {
  SentryNode.init({
    dsn: _sentryDsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
  });
}
initTracing();

// Registrado logo no boot: sem Redis configurado, comandos internos do BullMQ rejeitam com
// "Connection is closed." fora de qualquer await nosso, e a rejeicao nao tratada derrubava o
// processo poucos segundos depois de o servidor subir (deploy falhando com status 1).
import { registerProcessGuards } from './src/lib/process-guards.js';
import { attachVoiceSupervisorSocket } from './src/lib/realtime/voiceSupervisorSocket.js';
registerProcessGuards();

import express from 'express';
import 'dotenv/config';
import { env } from './src/config/env.js';
import { logger } from './src/lib/logger.js';
import { prisma } from './src/lib/prisma.js';
import { shutdownLangfuse } from './src/lib/langfuse.js';
import { connection, rateLimiterConnection, cacheConnection } from './src/lib/queue/redis.js';
import { sseService } from './src/features/notifications/sse.service.js';
import { errorHandler } from './src/shared/middlewares/errorHandler.js';
import { sanitizeRequest } from './src/shared/middlewares/sanitizeRequest.js';

import {
  assertAllowedOriginsConfigured,
  applySecurityMiddleware,
} from './src/bootstrap/security.js';
import { warnUnconfiguredSecondaryIntegrations } from './src/bootstrap/integrationsHealthCheck.js';
import { applyRateLimiters } from './src/bootstrap/rateLimiters.js';
import { mountPreJsonWebhooks } from './src/bootstrap/webhooks.js';
import {
  applyHttpMetricsMiddleware,
  mountMetricsEndpoint,
  applyRequestObservability,
} from './src/bootstrap/observability.js';
import { mountApiDocs } from './src/bootstrap/apiDocs.js';
import { mountHealthChecks } from './src/bootstrap/healthchecks.js';
import { applyHttpTimeouts } from './src/bootstrap/httpTimeouts.js';
import { preloadRntrcTerritorialSnapshot } from './src/shared/services/rntrcTerritorialRisk.service.js';
import { mountAuthHandler } from './src/bootstrap/auth.js';
import { mountBullBoard } from './src/bootstrap/bullBoard.js';
import { mountFeatureRoutes } from './src/bootstrap/routes.js';
import { mountFrontend } from './src/bootstrap/frontend.js';
import { startEmbeddedWorkers } from './src/bootstrap/workers.js';
import { createGracefulShutdown, registerShutdownSignals } from './src/bootstrap/shutdown.js';
import { bootstrapApplicationServices } from './src/bootstrap/appServices.js';
import { assertDbRoleIsLeastPrivilege } from './src/bootstrap/dbRoleCheck.js';

// Falha rápido no boot, antes de qualquer outra etapa, se a aplicação subiria "saudável" em
// produção mas rejeitando todo tráfego real por CORS — ver src/bootstrap/security.ts.
assertAllowedOriginsConfigured();

// Visibilidade (não bloqueante) de integrações secundárias sem credencial configurada — ver
// src/bootstrap/integrationsHealthCheck.ts.
warnUnconfiguredSecondaryIntegrations();

async function startServer() {
  // Papel do banco com menor privilégio (sem superuser/BYPASSRLS/posse) — fatal em produção.
  await assertDbRoleIsLeastPrivilege(prisma, { logger });
  const app = express();
  const PORT = parseInt(env.PORT, 10);

  // ── Segurança de borda (trust proxy, Helmet, CORS, compressão) ─────────
  applySecurityMiddleware(app);

  // ── Métrica de duração HTTP (opt-in via EXPOSE_METRICS) ─────────────────
  applyHttpMetricsMiddleware(app);

  // ── Rate limiting por rota ───────────────────────────────────────────────
  applyRateLimiters(app);

  // ── Webhooks montados antes do parser JSON global ───────────────────────
  mountPreJsonWebhooks(app);

  app.use(express.json({ limit: env.JSON_BODY_LIMIT }));
  // CORREÇÃO: JSON_BODY_LIMIT definida em env.ts (default '2mb') mas um valor hardcoded '10mb'
  // sobrescrevia a configuração da env completamente — corrigido usando env.JSON_BODY_LIMIT.

  // ── Anti prototype-pollution / envenenamento de string ────────────────────
  // AUD-1 (achado 15-21 P2-4): o middleware existia sem nunca ter sido montado. Posição
  // deliberada: DEPOIS do express.json (precisa do body parseado) e DEPOIS dos webhooks
  // pré-JSON de mountPreJsonWebhooks — esses validam assinatura HMAC sobre o corpo cru e
  // não podem ter req.body reescrito. Cobre body/query/params de todas as rotas montadas
  // abaixo (auth Better Auth, BullBoard, features, frontend).
  app.use(sanitizeRequest);

  // ── Métricas Prometheus, documentação da API e health checks ────────────
  mountMetricsEndpoint(app);
  mountApiDocs(app);
  mountHealthChecks(app);

  // ── Auth (Better Auth) e UI de monitoramento de filas ────────────────────
  mountAuthHandler(app);
  mountBullBoard(app);

  // ── Rotas protegidas de todos os módulos de feature ──────────────────────
  applyRequestObservability(app);
  mountFeatureRoutes(app);

  // ── Frontend (Vite em dev, estáticos buildados em produção) ─────────────
  await mountFrontend(app);

  // ── Error Handler (deve ser o último middleware) ─────────────────────────
  app.use(errorHandler);

  // ── Serviços de aplicação (DI, sincronização de feature flags) ──────────
  bootstrapApplicationServices();
  // Snapshot RNTRC (~1 MB) fora do caminho da primeira requisição.
  void preloadRntrcTerritorialSnapshot();

  const server = app.listen(PORT, '0.0.0.0', () => {
    applyHttpTimeouts(server);
    logger.info({ port: PORT, env: env.NODE_ENV }, `Server running on http://localhost:${PORT}`);
  });

  // ── Socket.io (telemetria LiveSupervisor, autenticado e isolado por tenant) ─
  attachVoiceSupervisorSocket(server);

  // ── Workers embutidos (gated por ENABLE_EMBEDDED_WORKERS) ────────────────
  const workers = startEmbeddedWorkers();

  // ── Graceful shutdown ─────────────────────────────────────────────────────
  const shutdown = createGracefulShutdown({
    httpServer: server,
    workers,
    sseService,
    prisma,
    shutdownLangfuse,
    connection,
    rateLimiterConnection,
    cacheConnection,
    logger,
  });
  registerShutdownSignals(shutdown);
}

startServer().catch((err) => {
  logger.fatal({ err }, 'server.ts: falha fatal no bootstrap — encerrando o processo');
  process.exit(1);
});

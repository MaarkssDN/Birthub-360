import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { Queue } from 'bullmq';
import type { Express } from 'express';
import rateLimit from 'express-rate-limit';
import { getTenantId } from '../lib/async-context.js';
import { agentQueue } from '../lib/queue/agent.worker.js';
import { sanitizeDeadLetterData } from '../lib/queue/deadLetter.js';
import { leadsQueue } from '../lib/queue/index.js';
import { connection, queuesEnabled } from '../lib/queue/redis.js';
import { searchQueue } from '../lib/queue/search.queue.js';
import { authenticateToken } from '../shared/middlewares/authenticateToken.js';
import { requireTenant } from '../shared/middlewares/authorization.js';
import { requirePlatformOperator } from '../shared/middlewares/requirePlatformOperator.js';
import { requireRole } from '../shared/middlewares/requireRole.js';

/**
 * Limitador específico da rota administrativa do BullBoard para mitigar abuso e
 * satisfazer análise estática de segurança (CodeQL: Missing rate limiting).
 */
const bullBoardLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * SEC-003: Isolamento multi-tenant de dados de filas na origem (BullMQ).
 * Garante que dados de uma organização (Org B) não sejam enumerados ou
 * visualizados por usuários de outra organização (Org A) dentro do BullBoard.
 */
/**
 * Item 27/R22: fail-closed. Job sem organização, de outra organização ou sem
 * contexto de tenant NÃO expõe payload (antes: sem tenant/sem org vazava cru).
 * Job do próprio tenant passa sanitizado (PII mascarada, segredos redigidos).
 */
export function sanitizeJobForTenant(job: any, currentTenantId: string | undefined): any {
  if (!job?.data) return job;
  const jobOrgId = job.data.organizationId || job.data.tenantId;
  if (currentTenantId && jobOrgId === currentTenantId) {
    return { ...job, data: sanitizeDeadLetterData(job.data) };
  }
  return {
    ...job,
    data: {
      _redacted: true,
      organizationId: '[RESTRITO]',
      message:
        'Isolamento multi-tenant (SEC-003): payload de job restrito à organização de origem.',
    },
  };
}

export class TenantIsolatedBullMQAdapter extends BullMQAdapter {
  public override async getJobs(jobTypes: any[], start?: number, end?: number): Promise<any[]> {
    const jobs = await super.getJobs(jobTypes, start, end);
    const tenantId = getTenantId();
    return jobs.map((job) => sanitizeJobForTenant(job, tenantId));
  }

  public override async getJob(id: string): Promise<any> {
    const job = await super.getJob(id);
    if (!job) return job;
    return sanitizeJobForTenant(job, getTenantId());
  }
}

/** Filas visíveis no BullBoard (item 27: antes só 3, nenhuma DLQ). */
export const BULLBOARD_QUEUE_NAMES = [
  'whatsapp-command',
  'whatsapp-messages-dlq',
  'whatsapp-followup-queue',
  'enrichment-queue',
  'bitrix-outbound-sync',
  'external-crm-outbound-sync',
  'critical-mail',
  'batch-reports',
  'cadence-run-scanner',
  'deduplication-queue',
] as const;

export function mountBullBoard(app: Express): void {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath('/admin/queues');

  if (queuesEnabled) {
    const known = [leadsQueue, searchQueue, agentQueue].filter(Boolean);
    const byName = BULLBOARD_QUEUE_NAMES.map((name) => new Queue(name, { connection }));
    createBullBoard({
      queues: [...known, ...byName].map((queue) => new TenantIsolatedBullMQAdapter(queue as any)),
      serverAdapter,
    });
  }

  app.use(
    '/admin/queues',
    bullBoardLimiter,
    authenticateToken,
    requireTenant,
    requireRole(['ADMIN']),
    requirePlatformOperator,
    serverAdapter.getRouter(),
  );
}

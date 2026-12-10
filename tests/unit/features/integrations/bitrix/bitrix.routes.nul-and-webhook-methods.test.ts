import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const listRecentBitrixSyncLogsMock = vi.fn().mockResolvedValue([]);
const listSyncRulesMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/integrations/bitrix/bitrix.service', () => ({
  listRecentBitrixSyncLogs: (...a: unknown[]) => listRecentBitrixSyncLogsMock(...a),
  listSyncRules: (...a: unknown[]) => listSyncRulesMock(...a),
}));
vi.mock('@/features/integrations/bitrix/dailyPlanRoutes', async () => {
  const { Router } = await import('express');
  return { dailyPlanRoutes: Router() };
});
vi.mock('@/lib/security/auditLog.middleware', () => ({
  auditAccessMiddleware: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('@/shared/middlewares/requireRole', () => ({
  requireRole: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import { bitrixRoutes } from '@/features/integrations/bitrix/bitrix.routes';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: object }).user = { id: 'u1', organizationId: 'org-1', role: 'ADMIN' };
    next();
  });
  app.use('/api/integrations/bitrix', bitrixRoutes);
  return app;
}

beforeEach(() => vi.clearAllMocks());

describe('Bitrix — NUL em parâmetros (Postgres 22021 → 500)', () => {
  it('GET /sync-rules com NUL em connectionId → 400 e nenhuma query', async () => {
    const res = await request(buildApp()).get('/api/integrations/bitrix/sync-rules?connectionId=a%00b');

    expect(res.status).toBe(400);
    expect(listSyncRulesMock).not.toHaveBeenCalled();
  });

  it('GET /sync-logs com NUL em qualquer parâmetro → 400 e nenhuma query', async () => {
    const res = await request(buildApp()).get('/api/integrations/bitrix/sync-logs?take=1%00&x=%00');

    expect(res.status).toBe(400);
    expect(listRecentBitrixSyncLogsMock).not.toHaveBeenCalled();
  });

  it('GET /sync-logs sem NUL continua 200 (caminho feliz)', async () => {
    const res = await request(buildApp()).get('/api/integrations/bitrix/sync-logs?take=10');

    expect(res.status).toBe(200);
    expect(listRecentBitrixSyncLogsMock).toHaveBeenCalledWith('org-1', 10);
  });

  it('GET /sync-logs com take não numérico usa o padrão em vez de NaN', async () => {
    await request(buildApp()).get('/api/integrations/bitrix/sync-logs?take=abc');

    expect(listRecentBitrixSyncLogsMock).toHaveBeenCalledWith('org-1', undefined);
  });
});

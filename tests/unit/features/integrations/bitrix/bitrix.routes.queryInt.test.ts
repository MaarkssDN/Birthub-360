import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const listBitrixLeadsMock = vi.fn().mockResolvedValue({ leads: [], next: null, total: 0 });
const listBitrixDealsMock = vi.fn().mockResolvedValue({ deals: [], next: null, total: 0 });
const listRecentBitrixSyncLogsMock = vi.fn().mockResolvedValue([]);
const listExtractionRunsMock = vi.fn().mockResolvedValue([]);
vi.mock('@/features/integrations/bitrix/bitrix.service', () => ({
  listBitrixLeads: (...a: unknown[]) => listBitrixLeadsMock(...a),
  listBitrixDeals: (...a: unknown[]) => listBitrixDealsMock(...a),
  listRecentBitrixSyncLogs: (...a: unknown[]) => listRecentBitrixSyncLogsMock(...a),
  listExtractionRuns: (...a: unknown[]) => listExtractionRunsMock(...a),
}));
vi.mock('@/features/integrations/bitrix/dailyPlanRoutes', async () => {
  const { Router } = await import('express');
  return { dailyPlanRoutes: Router() };
});
vi.mock('@/lib/security/auditLog.middleware', () => ({
  auditAccessMiddleware: () => (_r: unknown, _s: unknown, next: () => void) => next(),
}));
vi.mock('@/shared/middlewares/requireRole', () => ({
  requireRole: () => (_r: unknown, _s: unknown, next: () => void) => next(),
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

describe.each([
  ['leads', listBitrixLeadsMock],
  ['deals', listBitrixDealsMock],
])('GET /%s — ?start= inteiro estrito', (path, serviceMock) => {
  const url = (qs: string) => `/api/integrations/bitrix/${path}?connectionId=c1&${qs}`;

  it('start válido passa ao serviço', async () => {
    const res = await request(buildApp()).get(url('start=50'));
    expect(res.status).toBe(200);
    expect(serviceMock.mock.calls[0][2]).toBe(50);
  });

  it.each(['start=-50', 'start=1.5', 'start=abc', 'start=1e3', 'start=99999999999999999999', ''])(
    '%s → padrão histórico 0, nunca negativo/fracionário/NaN ao provedor',
    async (qs) => {
      const res = await request(buildApp()).get(url(qs));
      expect(res.status).toBe(200);
      expect(serviceMock.mock.calls[0][2]).toBe(0);
    },
  );

  it('start repetido (array) → 0', async () => {
    const res = await request(buildApp()).get(url('start=10&start=20'));
    expect(res.status).toBe(200);
    expect(serviceMock.mock.calls[0][2]).toBe(0);
  });
});

describe('GET /deals — ?month=/?year= inteiros estritos', () => {
  const url = (qs: string) => `/api/integrations/bitrix/deals?connectionId=c1&${qs}`;

  it('month/year válidos passam ao serviço', async () => {
    const res = await request(buildApp()).get(url('month=3&year=2026'));
    expect(res.status).toBe(200);
    expect(listBitrixDealsMock.mock.calls[0][3]).toMatchObject({ month: 3, year: 2026 });
  });

  it.each([
    'month=13&year=2026',
    'month=0&year=2026',
    'month=1.5&year=2026',
    'month=abc&year=2026',
    'month=3&year=1999',
    'month=3&year=10000',
    'month=3&year=2026.5',
    '',
  ])('%s → filtro fora do padrão vira undefined', async (qs) => {
    const res = await request(buildApp()).get(url(qs));
    expect(res.status).toBe(200);
    const filters = listBitrixDealsMock.mock.calls[0][3];
    if (qs.startsWith('month=3')) {
      expect(filters.month).toBe(3);
      expect(filters.year).toBeUndefined();
    } else {
      expect(filters.month).toBeUndefined();
    }
  });
});

describe.each([
  ['sync-logs', listRecentBitrixSyncLogsMock],
  ['extractions', listExtractionRunsMock],
])('GET /%s — ?take= inteiro estrito', (path, serviceMock) => {
  const url = (qs: string) => `/api/integrations/bitrix/${path}?${qs}`;

  it('take válido passa ao serviço (teto é do serviço)', async () => {
    const res = await request(buildApp()).get(url('take=25'));
    expect(res.status).toBe(200);
    expect(serviceMock.mock.calls[0][1]).toBe(25);
  });

  it.each(['take=-5', 'take=0', 'take=1.5', 'take=abc', 'take=1e3', ''])(
    '%s → undefined (padrão do serviço), nunca fracionário ao Prisma',
    async (qs) => {
      const res = await request(buildApp()).get(url(qs));
      expect(res.status).toBe(200);
      expect(serviceMock.mock.calls[0][1]).toBeUndefined();
    },
  );
});

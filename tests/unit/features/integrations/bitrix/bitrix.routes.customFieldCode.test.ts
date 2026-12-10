import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const listBitrixLeadsMock = vi.fn().mockResolvedValue({ leads: [], next: null, total: 0 });
const listBitrixDealsMock = vi.fn().mockResolvedValue({ deals: [], next: null, total: 0 });
vi.mock('@/features/integrations/bitrix/bitrix.service', () => ({
  listBitrixLeads: (...a: unknown[]) => listBitrixLeadsMock(...a),
  listBitrixDeals: (...a: unknown[]) => listBitrixDealsMock(...a),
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
])('GET /%s — customFieldCode', (path, serviceMock) => {
  const url = (qs: string) => `/api/integrations/bitrix/${path}?connectionId=c1&${qs}`;

  it.each(['__proto__', 'constructor', 'prototype', 'UF_CRM_a-b', 'TITLE'])(
    'customFieldCode=%s → 400 e nenhuma chamada ao serviço',
    async (code) => {
      const res = await request(buildApp()).get(url(`customFieldCode=${code}&customFieldValue=x`));

      expect(res.status).toBe(400);
      expect(serviceMock).not.toHaveBeenCalled();
    },
  );

  it('customFieldCode válido passa (normalizado) ao serviço', async () => {
    const res = await request(buildApp()).get(url('customFieldCode=uf_crm_9&customFieldValue=x'));

    expect(res.status).toBe(200);
    expect(serviceMock.mock.calls[0][3]).toMatchObject({ customFieldCode: 'UF_CRM_9' });
  });

  it('sem customFieldCode segue normal (200)', async () => {
    const res = await request(buildApp()).get(url(''));

    expect(res.status).toBe(200);
    expect(serviceMock.mock.calls[0][3].customFieldCode).toBeUndefined();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { rlsMock, queryRawMock } = vi.hoisted(() => ({
  rlsMock: vi.fn(),
  queryRawMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { coldCallRun: { findMany: vi.fn().mockResolvedValue([]) } },
  withRlsContext: (...args: unknown[]) => rlsMock(...args),
}));

vi.mock('@/features/integrations/birth-voice/birthVoice.service', () => ({
  callLead: vi.fn(),
  BirthVoiceNotConfiguredError: class BirthVoiceNotConfiguredError extends Error {},
  NoPhoneNumberError: class NoPhoneNumberError extends Error {},
  SuppressedNumberError: class SuppressedNumberError extends Error {},
}));

vi.mock('@/features/integrations/birth-voice/callSuppression.service', () => ({
  listSuppressions: vi.fn().mockResolvedValue([]),
  recordOptOut: vi.fn(),
  normalizeSuppressionKey: vi.fn(),
}));

vi.mock('@/features/integrations/birth-voice/coldCall.service', () => ({
  enabledOrganizations: vi.fn().mockResolvedValue([]),
  callWindowFromEnv: vi.fn().mockReturnValue({}),
  dialPolicyFromEnv: vi.fn().mockReturnValue({}),
}));

import { birthVoiceRoutes } from '@/features/integrations/birth-voice/birthVoice.routes';
import { saoPauloDateKey } from '@/features/integrations/birth-voice/dailyCalls';
import { errorHandler } from '@/shared/middlewares/errorHandler';

function buildApp(role?: string, organizationId = 'org-sintetica-a') {
  const app = express();
  app.use(express.json());
  if (role) {
    app.use((req, _res, next) => {
      (req as unknown as { user: { id: string; organizationId: string; role: string } }).user = {
        id: 'usuario-sintetico',
        organizationId,
        role,
      };
      next();
    });
  }
  app.use('/api/integrations/birth-voice', birthVoiceRoutes);
  app.use(errorHandler);
  return app;
}

const URL = '/api/integrations/birth-voice/calls/daily';

beforeEach(() => {
  rlsMock.mockReset();
  queryRawMock.mockReset();
  rlsMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ $queryRaw: queryRawMock }),
  );
  queryRawMock.mockResolvedValue([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T15:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/integrations/birth-voice/calls/daily — volume diário real', () => {
  it('ADMIN recebe série de 30 dias terminando hoje (São Paulo), com zeros nos dias sem chamada', async () => {
    queryRawMock.mockResolvedValue([
      { date: '2026-12-10', calls: 4 },
      { date: '2026-12-12', calls: 1 },
    ]);
    const res = await request(buildApp('ADMIN')).get(URL);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.days).toBe(30);
    expect(res.body.data.timezone).toBe('America/Sao_Paulo');
    const series = res.body.data.series as Array<{ date: string; calls: number }>;
    expect(series).toHaveLength(30);
    expect(series.at(-1)).toEqual({ date: '2026-12-12', calls: 1 });
    expect(series.at(-3)).toEqual({ date: '2026-12-10', calls: 4 });
    expect(series[0]?.date).toBe('2026-11-13');
    expect(series.filter((p) => p.calls === 0)).toHaveLength(28);
  });

  it('consulta só a organização da sessão, dentro do contexto RLS, com janela de days+1 dias', async () => {
    await request(buildApp('GESTOR', 'org-sintetica-b')).get(URL + '?days=7');

    expect(rlsMock).toHaveBeenCalledTimes(1);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const [strings, ...values] = queryRawMock.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join('?');
    expect(sql).toContain('FROM "VoiceCallLog"');
    expect(sql).toContain('"organizationId" = ?');
    expect(values[0]).toBe('org-sintetica-b');
    const since = values[1] as Date;
    expect(since).toBeInstanceOf(Date);
    expect(Date.now() - since.getTime()).toBe(8 * 24 * 60 * 60 * 1000);
  });

  it('days da query é respeitado e clampado em 90', async () => {
    const sete = await request(buildApp('ADMIN')).get(URL + '?days=7');
    expect(sete.body.data.days).toBe(7);
    expect(sete.body.data.series).toHaveLength(7);

    const acima = await request(buildApp('ADMIN')).get(URL + '?days=500');
    expect(acima.body.data.days).toBe(90);
    expect(acima.body.data.series).toHaveLength(90);
  });

  it.each(['CLOSER', 'SDR', 'VISUALIZADOR'])('%s recebe 403 e a consulta não roda', async (role) => {
    const res = await request(buildApp(role)).get(URL);
    expect(res.status).toBe(403);
    expect(rlsMock).not.toHaveBeenCalled();
  });

  it('sem sessão recebe 401 e a consulta não roda', async () => {
    const res = await request(buildApp()).get(URL);
    expect(res.status).toBe(401);
    expect(rlsMock).not.toHaveBeenCalled();
  });

  it('"daily" não é capturado como id de chamada: a rota responde o relatório diário', async () => {
    const res = await request(buildApp('ADMIN')).get(URL);
    expect(res.body.data).toHaveProperty('series');
    expect(res.body.data.series.at(-1)?.date).toBe(saoPauloDateKey(new Date()));
  });

  it('falha do banco vai para o tratador de erro, sem responder série vazia como dado', async () => {
    rlsMock.mockRejectedValue(new Error('falha sintética do banco'));
    const res = await request(buildApp('ADMIN')).get(URL);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(res.body.success).not.toBe(true);
    expect(res.body.data?.series).toBeUndefined();
  });
});

/**
 * Cobre a rota POST /api/gamification/coaching/weekly — coaching semanal por IA do vendedor
 * autenticado (Piloto 007, .claude/PILOTS.md). Foco: o nome/organização usados vêm sempre da
 * sessão autenticada (nunca do body), um role inválido no body é ignorado, e erros propagam pro
 * error handler global.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { http, passthrough } from 'msw';
import { server } from '../../../mocks/server';

const computeMock = vi.fn();
const generateCoachingReportMock = vi.fn();
const findUniqueMock = vi.fn();
const getSellerProfileMock = vi.fn();
const getLeaderboardMock = vi.fn();

vi.mock('@/features/gamification/services/sellerPerformanceAggregator.service', () => ({
  sellerPerformanceAggregator: { compute: (...args: unknown[]) => computeMock(...args) },
}));

vi.mock('@/features/gamification/services/seller-coaching.service', () => ({
  sellerCoachingService: {
    generateCoaching: (...args: unknown[]) => generateCoachingReportMock(...args),
    generateCoachingReport: (...args: unknown[]) => generateCoachingReportMock(...args),
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...args: unknown[]) => findUniqueMock(...args) } },
}));

vi.mock('@/features/gamification/application/GamificationUseCases', () => ({
  GamificationUseCases: class {
    getSellerProfile = (...args: unknown[]) => getSellerProfileMock(...args);
    getLeaderboard = (...args: unknown[]) => getLeaderboardMock(...args);
  },
}));

import { gamificationRoutes } from '@/features/gamification/routes/gamification.routes';
import { AppError, errorHandler } from '@/shared/middlewares/errorHandler';

function buildApp(user = { id: 'user-1', organizationId: 'org-1', role: 'SDR' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: typeof user }).user = user;
    next();
  });
  app.use('/api/gamification', gamificationRoutes);
  app.use(errorHandler);
  return app;
}

const performanceFixture = {
  callsMade: 10,
  meetingsScheduled: 2,
  dealsClosed: 1,
  avgTicket: 5000,
  conversionRatePercent: 20,
};

const reportFixture = {
  motivationalHeadline: 'Boa semana!',
  overallGrade: 'B',
  celebrationPoint: 'x',
  criticalGaps: [],
  actionableMicroHabits: [],
  suggestedTrainingTopic: 'x',
  nextWeekTargetFocus: 'x',
};

beforeEach(() => {
  vi.clearAllMocks();
  findUniqueMock.mockResolvedValue({ name: 'Maria Silva' });
  computeMock.mockResolvedValue(performanceFixture);
  generateCoachingReportMock.mockResolvedValue(reportFixture);
  server.use(http.post(/^http:\/\/127\.0\.0\.1:\d+\/api\/gamification/, () => passthrough()));
});

describe('gamification routes', () => {
  it('POST /coaching/weekly usa nome e organização do usuário autenticado, nunca o que vem no body', async () => {
    const app = buildApp({ id: 'user-1', organizationId: 'org-42', role: 'SDR' });
    const res = await request(app)
      .post('/api/gamification/coaching/weekly')
      .send({ owner: 'outro-vendedor', organizationId: 'org-invasora' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { report: reportFixture, performance: performanceFixture, period: expect.any(String) },
    });
    expect(computeMock).toHaveBeenCalledWith('org-42', 'Maria Silva', expect.anything());
    expect(generateCoachingReportMock).toHaveBeenCalledWith(
      expect.objectContaining({ sellerName: 'Maria Silva' }),
    );
  });

  it('ignora um role inválido enviado no body em vez de repassá-lo à IA', async () => {
    const app = buildApp();
    await request(app).post('/api/gamification/coaching/weekly').send({ role: 'papel-inventado' });

    expect(generateCoachingReportMock).toHaveBeenCalledWith(
      expect.objectContaining({ role: undefined }),
    );
  });

  it('aceita um role válido enviado no body', async () => {
    const app = buildApp();
    await request(app).post('/api/gamification/coaching/weekly').send({ role: 'SDR / Hunter' });

    expect(generateCoachingReportMock).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'SDR / Hunter' }),
    );
  });

  it('responde 404 quando o usuário autenticado não existe mais na base', async () => {
    findUniqueMock.mockResolvedValue(null);
    const app = buildApp();

    const res = await request(app).post('/api/gamification/coaching/weekly').send({});

    expect(res.status).toBe(404);
    expect(computeMock).not.toHaveBeenCalled();
  });

  it('propaga erro do agregador pro error handler global', async () => {
    computeMock.mockRejectedValue(new Error('Banco indisponível'));
    const app = buildApp();

    const res = await request(app).post('/api/gamification/coaching/weekly').send({});

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });
});

/**
 * Escopo de `?seller=` (ORDEM 04 — RBAC): `/profile` e `/coaching` consultam dados
 * INDIVIDUAIS de vendedor. Papéis de gestão (ADMIN/GESTOR) podem pedir qualquer seller;
 * os demais ficam restritos ao próprio nome da sessão — o parâmetro é ignorado, nunca
 * confiado. O leaderboard é dado compartilhado do tenant e segue aberto a autenticados.
 */
describe('gamification routes — escopo de seller por papel', () => {
  it('SDR pedindo ?seller=colega recebe o próprio perfil, não o do colega', async () => {
    getSellerProfileMock.mockResolvedValue({ seller: 'Maria Silva' });
    const app = buildApp({ id: 'user-1', organizationId: 'org-1', role: 'SDR' });

    const res = await request(app).get('/api/gamification/profile?seller=Colega%20 Silva');

    expect(res.status).toBe(200);
    expect(getSellerProfileMock).toHaveBeenCalledWith('org-1', 'Maria Silva');
  });

  it('GESTOR consegue consultar o perfil de outro vendedor', async () => {
    getSellerProfileMock.mockResolvedValue({ seller: 'João Souza' });
    const app = buildApp({ id: 'gestor-1', organizationId: 'org-1', role: 'GESTOR' });

    const res = await request(app).get('/api/gamification/profile?seller=Jo%C3%A3o%20Souza');

    expect(res.status).toBe(200);
    expect(getSellerProfileMock).toHaveBeenCalledWith('org-1', 'João Souza');
  });

  it('SDR pedindo coaching de colega recebe coaching do próprio desempenho', async () => {
    const app = buildApp({ id: 'user-1', organizationId: 'org-1', role: 'SDR' });

    const res = await request(app).get('/api/gamification/coaching?seller=Colega');

    expect(res.status).toBe(200);
    expect(computeMock).toHaveBeenCalledWith('org-1', 'Maria Silva', expect.anything());
  });

  it('leaderboard segue acessível a qualquer papel autenticado do tenant', async () => {
    getLeaderboardMock.mockResolvedValue({ rankings: [] });
    const app = buildApp({ id: 'user-1', organizationId: 'org-1', role: 'VISUALIZADOR' });

    const res = await request(app).get('/api/gamification/leaderboard');

    expect(res.status).toBe(200);
    expect(getLeaderboardMock).toHaveBeenCalledWith('org-1', expect.anything());
  });
});

describe('gamification routes — IA não configurada degrada em 200 explícito (nunca 5xx)', () => {
  beforeEach(() => {
    findUniqueMock.mockResolvedValue({ name: 'Maria Silva' });
    computeMock.mockResolvedValue(performanceFixture);
    generateCoachingReportMock.mockRejectedValue(new AppError('Coaching por IA indisponível.', 503));
  });

  it('GET /coaching → 200, coaching null e unavailable, métricas reais preservadas', async () => {
    const res = await request(buildApp()).get('/api/gamification/coaching');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      metrics: performanceFixture,
      coaching: null,
      unavailable: { reason: 'AI_NOT_CONFIGURED' },
    });
  });

  it('POST /coaching/weekly → 200, report null e unavailable', async () => {
    const res = await request(buildApp()).post('/api/gamification/coaching/weekly').send({});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      report: null,
      performance: performanceFixture,
      unavailable: { reason: 'AI_NOT_CONFIGURED' },
    });
  });

  it('falha de upstream (502) continua sendo erro, não é mascarada', async () => {
    generateCoachingReportMock.mockRejectedValue(new AppError('upstream', 502));
    expect((await request(buildApp()).get('/api/gamification/coaching')).status).toBe(502);
  });
});

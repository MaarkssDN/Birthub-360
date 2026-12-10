/**
 * Schemathesis #567: `invoke()` trocava QUALQUER falha de IA por `new Error(errorPrefix)` → 500, mesmo
 * quando a causa era IA não configurada (409) ou provedores indisponíveis (503). Agora erros
 * tipados (`AppError`) mantêm o status, com a mensagem de negócio (sem vazar detalhe técnico).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let invokeImpl: () => Promise<unknown> = async () => ({});
vi.mock('../../../../src/lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke: () => invokeImpl() }),
  withRetry: (fn: () => Promise<unknown>) => fn(),
  logAiUsage: vi.fn(),
  cleanAndParseJson: vi.fn(),
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { aiEngineSetting: { findUnique: vi.fn().mockResolvedValue(null) } },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../src/features/intelligence/services/guardrails.service.js', () => ({
  redactAndTrackPiiLeak: vi.fn(async (t: string) => t),
}));
vi.mock('../../../../src/features/notifications/notification.service.js', () => ({
  notificationService: { create: vi.fn() },
}));

import { CommercialIntelligenceAiService } from '../../../../src/features/commercial-intelligence/infra/CommercialIntelligenceAiService.js';
import { AppError } from '../../../../src/shared/middlewares/errorHandler.js';

const overview = {
  isEmpty: false,
  period: '2026-12',
  goal: null,
  closedAmount: 0,
  closedCount: 0,
  pctOfGoal: null,
  forecastAmount: 0,
  gapForecast: null,
  pipelineTotal: 0,
  pipelineTotalCount: 0,
  coverageMonth: { coverage: null, coverageRecommended: null },
  coverageProtection: [{}, { label: 'M+1', coverage: null, status: 'ok' }],
  forecastConfidence: { score: null, classification: '' },
  previousPeriod: null,
};
const useCases = {
  executiveOverview: vi.fn().mockResolvedValue(overview),
  alerts: vi.fn().mockResolvedValue([]),
  aging: vi.fn().mockResolvedValue({ byStage: [], criticalThresholdDays: 30 }),
  pipelineCreation: vi.fn().mockResolvedValue({ pacePercent: null }),
};
const service = new CommercialIntelligenceAiService(useCases as never);
const filter = { month: '2026-12' } as never;

beforeEach(() => {
  invokeImpl = async () => ({});
});

describe('CommercialIntelligenceAiService.generateExecutiveSummary — status de falha de IA', () => {
  it('caminho feliz devolve o resumo', async () => {
    invokeImpl = async () => ({
      content: 'Resumo ok',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    const r = await service.generateExecutiveSummary('org-1', filter);
    expect(r.summary).toBe('Resumo ok');
  });

  it('IA não configurada (AppError 409) mantém 409 e a mensagem de negócio', async () => {
    invokeImpl = () =>
      Promise.reject(new AppError('Nenhum motor de IA configurado. Defina GROQ_API_KEY', 409));
    const err = await service.generateExecutiveSummary('org-1', filter).then(
      () => null,
      (e: unknown) => e as AppError,
    );
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(409);
    expect(err.message).toBe('Não foi possível gerar o resumo executivo agora.');
  });

  it('falha não tipada continua Error genérico (sem vazar detalhe)', async () => {
    invokeImpl = () => Promise.reject(new Error('boom interno'));
    const err = await service.generateExecutiveSummary('org-1', filter).then(
      () => null,
      (e: unknown) => e as AppError,
    );
    expect(err).not.toBeInstanceOf(AppError);
    expect(err.message).toBe('Não foi possível gerar o resumo executivo agora.');
  });
});

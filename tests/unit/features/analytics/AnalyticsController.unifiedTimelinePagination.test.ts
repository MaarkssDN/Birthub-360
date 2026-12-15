import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsUseCases } from '@/features/analytics/application/AnalyticsUseCases';
import { AnalyticsController } from '@/features/analytics/presentation/AnalyticsController';
import { AppError } from '@/shared/middlewares/errorHandler';

const ORG = 'org-timeline-test';

function setup(query: Record<string, unknown>) {
  const unifiedTimeline = vi.fn().mockImplementation(async (_org: string, q: any) => ({
    events: [],
    total: 0,
    page: q.page,
    limit: q.limit,
    totalPages: 1,
  }));
  const controller = new AnalyticsController({ unifiedTimeline } as unknown as AnalyticsUseCases);
  const req = { user: { organizationId: ORG }, query } as any;
  const res = { json: vi.fn() } as any;
  const next = vi.fn();
  return { controller, req, res, next, unifiedTimeline };
}

describe('AnalyticsController.getUnifiedTimeline — paginação conforme docs/openapi.yaml', () => {
  it('sem page/limit usa os defaults 1 e 50', async () => {
    const { controller, req, res, next, unifiedTimeline } = setup({});
    await controller.getUnifiedTimeline(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(unifiedTimeline).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ page: 1, limit: 50 }),
    );
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ page: 1, limit: 50 }) }),
    );
  });

  it('aceita valores dentro do contrato (page=3, limit=200)', async () => {
    const { controller, req, res, next, unifiedTimeline } = setup({ page: '3', limit: '200' });
    await controller.getUnifiedTimeline(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(unifiedTimeline).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ page: 3, limit: 200 }),
    );
  });

  it.each([
    // caso do Schemathesis (#782): page enorme virava 2.04e+22 em meta.page
    [{ page: '20469273878953327591424' }],
    [{ page: '2e22' }],
    [{ page: '1e3' }],
    [{ page: '9007199254740992' }],
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ page: 'abc' }],
    [{ page: '' }],
    [{ page: ['1', '2'] }],
    [{ limit: '-888127' }],
    [{ limit: '0' }],
    [{ limit: '201' }],
    [{ limit: '5e1' }],
  ])('rejeita %o com AppError 400 sem consultar o use case', async (query) => {
    const { controller, req, res, next, unifiedTimeline } = setup(query);
    await controller.getUnifiedTimeline(req, res, next);
    expect(unifiedTimeline).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
  });

  it('aceita o maior page seguro do contrato (Number.MAX_SAFE_INTEGER)', async () => {
    const { controller, req, res, next, unifiedTimeline } = setup({
      page: String(Number.MAX_SAFE_INTEGER),
    });
    await controller.getUnifiedTimeline(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(unifiedTimeline).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ page: Number.MAX_SAFE_INTEGER }),
    );
  });
});

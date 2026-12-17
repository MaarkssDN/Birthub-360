import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-DEALS-20261215 — overview/deals sem falso sucesso:
 * sem organização → 401 (não KPIs zerados/lista vazia com success), e falha real
 * do caso de uso propaga via next(error) em vez de virar "pipeline vazio".
 */

vi.mock('../../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../../shared/services/crmEventBus.js', () => ({
  publishCrmStageChange: vi.fn(),
}));

const { Crm360Controller } = await import('../Crm360Controller.js');

function makeRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

function makeController(overrides: Record<string, unknown> = {}) {
  const useCases = {
    getOverview: vi.fn().mockResolvedValue({ kpis: { openDeals: 3 } }),
    getDeals: vi.fn().mockResolvedValue([{ id: 'deal-1' }]),
    ...overrides,
  };
  return { controller: new Crm360Controller(useCases as never), useCases };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Crm360Controller.getOverview — sem falso sucesso', () => {
  it('sem organização na sessão → 401 success:false, sem chamar o caso de uso', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getOverview({ user: {} } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(useCases.getOverview).not.toHaveBeenCalled();
  });

  it('falha do caso de uso propaga via next(error), sem KPIs zerados', async () => {
    const boom = new Error('banco indisponível');
    const { controller } = makeController({
      getOverview: vi.fn().mockRejectedValue(boom),
    });
    const res = makeRes();
    const next = vi.fn();
    await controller.getOverview({ user: { organizationId: 'org-1' } } as never, res, next);
    expect(next).toHaveBeenCalledWith(boom);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('caminho feliz devolve os dados da organização da sessão', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getOverview({ user: { organizationId: 'org-1' } } as never, res, vi.fn());
    expect(useCases.getOverview).toHaveBeenCalledWith('org-1');
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { kpis: { openDeals: 3 } },
    });
  });
});

describe('Crm360Controller.getDeals — sem falso sucesso', () => {
  it('sem organização na sessão → 401, não 200 + []', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getDeals({ user: {} } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(useCases.getDeals).not.toHaveBeenCalled();
  });

  it('falha do caso de uso propaga via next(error), não 200 + []', async () => {
    const boom = new Error('RLS negou a leitura');
    const { controller } = makeController({
      getDeals: vi.fn().mockRejectedValue(boom),
    });
    const res = makeRes();
    const next = vi.fn();
    await controller.getDeals({ user: { organizationId: 'org-1' } } as never, res, next);
    expect(next).toHaveBeenCalledWith(boom);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('lista vazia real continua 200 + []', async () => {
    const { controller } = makeController({
      getDeals: vi.fn().mockResolvedValue([]),
    });
    const res = makeRes();
    await controller.getDeals({ user: { organizationId: 'org-1' } } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith([]);
  });
});

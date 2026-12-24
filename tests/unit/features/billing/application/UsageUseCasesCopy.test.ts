/**
 * FIX-CRM-RECEITA-30 — consumo/custo de IA sem tenant/modelo/prompt invisível ou fullwidth.
 * Cópia de PDF/planilha/painel não pode consultar tenant fantasma (custo some da tela)
 * nem duplicar modelo/prompt nas duas grafias.
 */
import { describe, expect, it, vi } from 'vitest';
import { UsageUseCases } from '@/features/billing/application/UsageUseCases';
import type { UsageRepository } from '@/features/billing/domain/Usage';
import { UsageController } from '@/features/billing/presentation/UsageController';

function buildRepo(overrides: Partial<UsageRepository> = {}): UsageRepository {
  return {
    findLogsSince: vi.fn().mockResolvedValue([]),
    groupByModel: vi.fn().mockResolvedValue([]),
    groupByPrompt: vi.fn().mockResolvedValue([]),
    sumCostSince: vi.fn().mockResolvedValue(0),
    countUnattributed: vi.fn().mockResolvedValue(0),
    ...overrides,
  };
}

describe('FIX-CRM-RECEITA-30 usage sem tenant/modelo invisível ou fullwidth', () => {
  it('tenant em variante consulta a forma limpa em todas as fontes', async () => {
    const repo = buildRepo();
    const r = await new UsageUseCases(repo).summary('ｏｒｇ-１\ufeff', 7);
    expect(r.daily).toHaveLength(7);
    for (const fn of [repo.findLogsSince, repo.groupByModel, repo.groupByPrompt, repo.sumCostSince]) {
      expect(vi.mocked(fn).mock.calls[0][0]).toBe('org-1');
    }
  });

  it('tenant só-invisível é erro visível sem consultar (custo não some como vazio)', async () => {
    const repo = buildRepo();
    await expect(new UsageUseCases(repo).summary('\u200b\ufeff', 30)).rejects.toThrow();
    expect(repo.groupByModel).not.toHaveBeenCalled();
    expect(repo.findLogsSince).not.toHaveBeenCalled();
  });

  it('modelo/prompt legado nas duas grafias entra uma vez só, somado; só-invisível vira Não identificado', async () => {
    const repo = buildRepo({
      groupByDay: vi.fn().mockResolvedValue([]),
      groupByModel: vi.fn().mockResolvedValue([
        { model: 'ｇｐｔ-４ｏ\u200b', tokens: 100, cost: 0.01, calls: 1, avgLatencyMs: 100 },
        { model: 'gpt-4o', tokens: 300, cost: 0.03, calls: 3, avgLatencyMs: 300 },
        { model: '\u200b', tokens: 10, cost: 0.001, calls: 1, avgLatencyMs: 50 },
      ]),
      groupByPrompt: vi.fn().mockResolvedValue([
        { promptId: 'ｍｅｅｔｉｎｇ-ｓｙｎｔｈｅｓｉｓ', tokens: 100, cost: 0.01, calls: 1 },
        { promptId: 'meeting-synthesis', tokens: 200, cost: 0.02, calls: 2 },
        { promptId: '\ufeff', tokens: 5, cost: 0.0005, calls: 1 },
      ]),
    });
    const r = await new UsageUseCases(repo).summary('org-1', 30);
    expect(r.byModel).toHaveLength(2);
    expect(r.byModel[0]).toMatchObject({ model: 'gpt-4o', tokens: 400, calls: 4 });
    expect(r.byModel[0].cost).toBeCloseTo(0.04, 6);
    expect(r.byModel[0].avgLatencyMs).toBe(250);
    expect(r.byModel[1].model).toBe('Não identificado');
    expect(r.byPrompt).toHaveLength(2);
    expect(r.byPrompt[0]).toMatchObject({ promptId: 'meeting-synthesis', tokens: 300, calls: 3 });
    expect(r.byPrompt[1].promptId).toBe('Não identificado');
    expect(r.totalCalls).toBe(5);
  });

  it('days em variante no controller casa o período pedido, não o padrão', async () => {
    const summary = vi.fn().mockResolvedValue({ ok: true });
    const controller = new UsageController({ summary } as never);
    const res = { json: vi.fn() };
    await controller.getSummary(
      { user: { organizationId: 'org-1' }, query: { days: '７\u200b' } } as never,
      res as never,
      vi.fn(),
    );
    expect(summary).toHaveBeenCalledWith('org-1', 7);
  });
});

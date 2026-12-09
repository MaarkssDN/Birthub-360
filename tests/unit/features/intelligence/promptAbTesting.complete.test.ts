/**
 * §25 (nenhuma métrica fabricada): completePromptExperiment gravava conversão 30%, latência 1200ms
 * e erro 5% inventados. Sem atribuição de execução→variante, o encerramento grava `null`
 * (não medido) e nenhum vencedor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findFirst = vi.fn();
const update = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { promptExperiment: { findFirst, update } },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { completePromptExperiment, startPromptExperiment } = await import(
  '../../../../src/features/intelligence/services/promptAbTesting.service.js'
);

beforeEach(() => {
  findFirst.mockReset();
  update.mockReset();
});

describe('completePromptExperiment', () => {
  it('encerra sem vencedor e com métricas null (nunca números simulados)', async () => {
    findFirst.mockResolvedValue({
      id: 'exp-1',
      organizationId: 'org-1',
      agentRole: 'SDR',
      startedAt: new Date().toISOString(),
      variants: [
        { id: 'v-a', variantName: 'A' },
        { id: 'v-b', variantName: 'B' },
      ],
    });
    update.mockResolvedValue({});

    const metrics = await completePromptExperiment('org-1', 'exp-1');

    expect(metrics).toHaveLength(2);
    for (const m of metrics) {
      expect(m).toMatchObject({
        executions: null,
        conversions: null,
        conversionRate: null,
        avgLatencyMs: null,
        totalCostUsd: null,
        humanOverrideRate: null,
        errorRate: null,
        attribution: 'UNAVAILABLE',
      });
    }
    expect(update).toHaveBeenCalledWith({
      where: { id: 'exp-1' },
      data: expect.objectContaining({ status: 'COMPLETED', winningVariantId: null, metrics }),
    });
  });

  it('experimento inexistente → AppError 404', async () => {
    findFirst.mockResolvedValue(null);
    await expect(completePromptExperiment('org-1', 'nao-existe')).rejects.toMatchObject({ statusCode: 404 });
    expect(update).not.toHaveBeenCalled();
  });

  it('filtra por organizationId no data layer (não depende só da RLS)', async () => {
    findFirst.mockResolvedValue({ id: 'exp-1', organizationId: 'org-1', variants: [] });
    update.mockResolvedValue({});

    await completePromptExperiment('org-1', 'exp-1');

    expect(findFirst).toHaveBeenCalledWith({ where: { id: 'exp-1', organizationId: 'org-1' } });
  });

  it('acesso cruzado: experimento da org A completado pela org B → 404 sem gravar', async () => {
    // O data layer filtra por tenant: para a org B o experimento da org A simplesmente não existe.
    findFirst.mockImplementation(async ({ where }: { where: { organizationId: string } }) =>
      where.organizationId === 'org-A'
        ? { id: 'exp-A', organizationId: 'org-A', variants: [{ id: 'v', variantName: 'A' }] }
        : null,
    );

    await expect(completePromptExperiment('org-B', 'exp-A')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Experimento não encontrado',
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('acesso cruzado também é recusado ao iniciar o experimento', async () => {
    findFirst.mockResolvedValue(null);
    await expect(startPromptExperiment('org-B', 'exp-A')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(update).not.toHaveBeenCalled();
  });
});

/**
 * §25 (nenhuma métrica fabricada): completePromptExperiment gravava conversão 30%, latência 1200ms
 * e erro 5% inventados. Sem atribuição de execução→variante, o encerramento grava `null`
 * (não medido) e nenhum vencedor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const update = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { promptExperiment: { findUnique, update } },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { completePromptExperiment } = await import(
  '../../../../src/features/intelligence/services/promptAbTesting.service.js'
);

beforeEach(() => {
  findUnique.mockReset();
  update.mockReset();
});

describe('completePromptExperiment', () => {
  it('encerra sem vencedor e com métricas null (nunca números simulados)', async () => {
    findUnique.mockResolvedValue({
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

    const metrics = await completePromptExperiment('exp-1');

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
    findUnique.mockResolvedValue(null);
    await expect(completePromptExperiment('nao-existe')).rejects.toMatchObject({ statusCode: 404 });
    expect(update).not.toHaveBeenCalled();
  });
});

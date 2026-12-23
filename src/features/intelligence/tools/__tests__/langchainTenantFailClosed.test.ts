import { beforeEach, describe, expect, it, vi } from 'vitest';

const getTenantIdMock = vi.fn<() => string | undefined>();
const leadFindMany = vi.fn(async () => []);

vi.mock('../../../../lib/async-context.js', () => ({
  getTenantId: () => getTenantIdMock(),
  getUserId: () => undefined,
}));
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: { lead: { findMany: leadFindMany } },
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe('tools LangChain singleton — tenant fail-closed (H70)', () => {
  beforeEach(() => {
    getTenantIdMock.mockReset();
    leadFindMany.mockClear();
  });

  it('sem contexto + organizationId nos args: erro e zero consulta', async () => {
    getTenantIdMock.mockReturnValue(undefined);
    const { pipelineManagementTool } = await import('../commercialTools.js');
    const out = await pipelineManagementTool.invoke({
      organizationId: 'org-alheia',
    } as never);
    expect(String(out)).toContain('Contexto de organização ausente');
    expect(leadFindMany).not.toHaveBeenCalled();
  });

  it('contexto A + arg B: consulta só A', async () => {
    getTenantIdMock.mockReturnValue('org-a');
    const { pipelineManagementTool } = await import('../commercialTools.js');
    await pipelineManagementTool.invoke({ organizationId: 'org-b' } as never);
    expect(leadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-a' }),
      }),
    );
  });

  it('schema exposto ao modelo sem organizationId', async () => {
    const { pipelineManagementTool } = await import('../commercialTools.js');
    const schema = pipelineManagementTool.schema as { shape?: Record<string, unknown> };
    expect(schema.shape).not.toHaveProperty('organizationId');
  });
});

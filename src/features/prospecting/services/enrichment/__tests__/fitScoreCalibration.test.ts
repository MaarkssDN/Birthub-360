import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock('../../../../../lib/prisma.js', () => ({
  prisma: { lead: { findMany: mocks.findMany } },
}));

import {
  type ClosedLeadFitOutcome,
  calibrateFitScoreFromClosedLeads,
  fetchClosedLeadFitOutcomes,
} from '../fitScoreCalibration.js';

function sample(over: Partial<ClosedLeadFitOutcome>): ClosedLeadFitOutcome {
  return {
    leadId: 'lead-1',
    score: 80,
    won: true,
    closedAt: new Date('2026-01-15T00:00:00Z'),
    ...over,
  };
}

describe('calibrateFitScoreFromClosedLeads — limites e determinismo', () => {
  it('descarta score inválido, data inválida e lead duplicado', () => {
    const result = calibrateFitScoreFromClosedLeads([
      sample({}),
      sample({}), // duplicado: conta uma vez
      sample({ leadId: 'lead-2', score: Number.NaN }),
      sample({ leadId: 'lead-3', score: 150 }),
      sample({ leadId: 'lead-4', score: -1 }),
      sample({ leadId: 'lead-5', closedAt: new Date('inválida') }),
      sample({ leadId: '  ' }),
    ]);
    expect(result.totalClosedSample).toBe(1);
    expect(result.tiers.find((t) => t.tier === 'Quente')?.sampleSize).toBe(1);
  });

  it('mesma entrada em ordem diferente produz mesma saída', () => {
    const samples = [
      sample({ leadId: 'b', closedAt: new Date('2026-02-01T00:00:00Z') }),
      sample({ leadId: 'a', closedAt: new Date('2026-02-01T00:00:00Z'), won: false }),
      sample({ leadId: 'c', score: 10, closedAt: new Date('2026-01-01T00:00:00Z') }),
    ];
    expect(calibrateFitScoreFromClosedLeads(samples)).toEqual(
      calibrateFitScoreFromClosedLeads([...samples].reverse()),
    );
  });
});

describe('fetchClosedLeadFitOutcomes — tenant', () => {
  beforeEach(() => vi.clearAllMocks());

  it('tenant vazio retorna [] sem consultar', async () => {
    await expect(fetchClosedLeadFitOutcomes('   ')).resolves.toEqual([]);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it('filtra lead e company pelo mesmo tenant', async () => {
    mocks.findMany.mockResolvedValue([]);
    await fetchClosedLeadFitOutcomes(' org-1 ');
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          company: { organizationId: 'org-1' },
        }),
      }),
    );
  });
});

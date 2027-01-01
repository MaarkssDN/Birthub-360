import { describe, expect, it, vi } from 'vitest';

vi.mock('../../queue/domainEventMesh.service.js', () => ({
  domainEventMesh: { publish: vi.fn().mockResolvedValue(undefined) },
}));

import { MultiRegionResilienceService } from './multiRegionResilience.service.js';

describe('MultiRegionResilienceService — sem telemetria fabricada', () => {
  it('começa sem regiões: nada é healthy sem medição registrada', async () => {
    const svc = new MultiRegionResilienceService();
    await expect(svc.listAllRegions()).resolves.toEqual([]);
    await expect(svc.getRegionHealth('sa-east-1')).rejects.toThrow(/desconhecida/);
  });

  it('failover nasce initiated, 0% redirecionado, sem duração/conclusão fabricadas', async () => {
    const svc = new MultiRegionResilienceService();
    const base = {
      status: 'healthy' as const,
      latencyMs: 10,
      errorRatePercent: 0,
      activeWorkersCount: 1,
      cacheHitRatio: 0.5,
      lastHealthCheckIso: new Date().toISOString(),
    };
    await svc.registerTelemetry({ region: 'sa-east-1', ...base });
    await svc.registerTelemetry({ region: 'us-east-1', ...base });
    const event = await svc.triggerFailover({
      fromRegion: 'sa-east-1',
      toRegion: 'us-east-1',
      reason: 'teste',
    });
    expect(event.status).toBe('initiated');
    expect(event.reroutedTrafficPercent).toBe(0);
    expect(event.statePreserved).toBe(false);
    expect(event.completedAt).toBeUndefined();
    expect(event.durationMs).toBeUndefined();
  });
});

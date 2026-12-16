import { describe, expect, it } from 'vitest';
import { acquireMissionSlot, releaseMissionSlot } from '../swarmConcurrency.service.js';
import {
  recordSwarmMissionRefused,
  swarmMissionRefusedTotal,
  swarmMissionsActive,
  swarmMissionsWaiting,
} from '../swarmMetrics.service.js';

async function countFor(reason: string): Promise<number> {
  const metric = await swarmMissionRefusedTotal.get();
  return metric.values.find((v) => v.labels.reason === reason)?.value ?? 0;
}

describe('swarmMetrics', () => {
  it('incrementa swarm_mission_refused_total por motivo, sem label de organização', async () => {
    const before = await countFor('missing_tenant');
    recordSwarmMissionRefused('missing_tenant');
    recordSwarmMissionRefused('runtime_disabled');
    expect(await countFor('missing_tenant')).toBe(before + 1);
    expect(await countFor('runtime_disabled')).toBeGreaterThanOrEqual(1);

    const metric = await swarmMissionRefusedTotal.get();
    for (const value of metric.values) {
      expect(Object.keys(value.labels)).toEqual(['reason']);
    }
  });

  it('gauges de ocupação refletem acquire/release do gate de concorrência', async () => {
    await expect(acquireMissionSlot('org-metricas', 'sess-metricas')).resolves.toBe('acquired');
    const active = await swarmMissionsActive.get();
    expect(active.values[0]?.value).toBeGreaterThanOrEqual(1);
    releaseMissionSlot('org-metricas', 'sess-metricas');
    const waiting = await swarmMissionsWaiting.get();
    expect(waiting.values[0]?.value).toBe(0);
  });
});

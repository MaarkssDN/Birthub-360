import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { assertSwarmRuntimeEnabled, isSwarmRuntimeDisabled, SwarmRuntimeDisabledError } =
  await import('../swarmKillSwitch.service.js');
const { logger } = await import('../../../../lib/logger.js');

describe('swarmKillSwitch', () => {
  it('vazio/ausente = nenhuma organização desligada (comportamento atual)', () => {
    expect(isSwarmRuntimeDisabled('org-a', undefined)).toBe(false);
    expect(isSwarmRuntimeDisabled('org-a', '')).toBe(false);
    expect(isSwarmRuntimeDisabled('org-a', '  ')).toBe(false);
  });

  it('lista desliga só as organizações nomeadas, com espaços tolerados', () => {
    expect(isSwarmRuntimeDisabled('org-a', 'org-a, org-b')).toBe(true);
    expect(isSwarmRuntimeDisabled('org-b', 'org-a,org-b')).toBe(true);
    expect(isSwarmRuntimeDisabled('org-c', 'org-a,org-b')).toBe(false);
  });

  it('* e all desligam para todas', () => {
    expect(isSwarmRuntimeDisabled('org-a', '*')).toBe(true);
    expect(isSwarmRuntimeDisabled('org-a', 'all')).toBe(true);
  });

  it('assert lança erro tipado e loga sem id de organização', () => {
    const previous = process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
    process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = 'org-desligada';
    try {
      expect(() => assertSwarmRuntimeEnabled('org-desligada')).toThrow(
        SwarmRuntimeDisabledError,
      );
      expect(() => assertSwarmRuntimeEnabled('org-ligada')).not.toThrow();
    } finally {
      if (previous === undefined) delete process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
      else process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = previous;
    }
    expect(logger.warn).toHaveBeenCalledWith(
      { event: 'swarm_runtime_disabled' },
      'Swarm mission refused',
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('org-');
  });
});

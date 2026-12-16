import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  FeatureFlagsUseCases,
  isFeatureFlagsKillSwitchActive,
} from '@/features/feature-flags/application/FeatureFlagsUseCases';
import { FEATURE_FLAG_REGISTRY } from '@/features/feature-flags/domain/FeatureFlag';
import { AppError } from '@/shared/middlewares/errorHandler';
import type {
  FeatureFlagRepository,
  FeatureFlagRecord,
  OrganizationOverride,
} from '@/features/feature-flags/domain/FeatureFlag';

// Cobre a lógica de resolução (item 7 da governança de 12 requisitos — Feature Flags):
// override da organização, se existir, senão o default global do catálogo.

function buildFakeRepository(
  overrides: Partial<FeatureFlagRepository> = {},
): FeatureFlagRepository {
  const base: FeatureFlagRepository = {
    upsertCatalogEntry: vi.fn().mockResolvedValue(undefined),
    findByKey: vi.fn().mockResolvedValue(null),
    findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue(null),
    findAllWithOrganizationOverride: vi.fn().mockResolvedValue([]),
    upsertOrganizationOverride: vi.fn().mockResolvedValue(undefined),
    deleteOrganizationOverride: vi.fn().mockResolvedValue(undefined),
  };
  return { ...base, ...overrides };
}

let repo: FeatureFlagRepository;
let useCases: FeatureFlagsUseCases;

beforeEach(() => {
  repo = buildFakeRepository();
  useCases = new FeatureFlagsUseCases(repo);
});

describe('FeatureFlagsUseCases', () => {
  describe('isEnabled', () => {
    it('resolve para false quando a chave não existe no catálogo (fail-closed)', async () => {
      repo = buildFakeRepository({
        findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue(null),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await expect(useCases.isEnabled('flag_inexistente', 'org-1')).resolves.toBe(false);
    });

    it('usa o default global quando a organização não tem override', async () => {
      repo = buildFakeRepository({
        findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue({
          id: 'flag-1',
          key: 'bug_report_module',
          description: 'x',
          enabled: true,
          organizationOverride: null,
        } satisfies FeatureFlagRecord & { organizationOverride: OrganizationOverride | null }),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await expect(useCases.isEnabled('bug_report_module', 'org-1')).resolves.toBe(true);
    });

    it('usa o override da organização quando ele existe, mesmo divergindo do default global', async () => {
      repo = buildFakeRepository({
        findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue({
          id: 'flag-1',
          key: 'bug_report_module',
          description: 'x',
          enabled: true,
          organizationOverride: { enabled: false },
        }),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await expect(useCases.isEnabled('bug_report_module', 'org-1')).resolves.toBe(false);
    });
  });

  describe('listResolvedForOrganization', () => {
    it('marca isOverridden só quando há override da organização', async () => {
      repo = buildFakeRepository({
        findAllWithOrganizationOverride: vi.fn().mockResolvedValue([
          { id: 'f1', key: 'flag_a', description: 'A', enabled: true, organizationOverride: null },
          {
            id: 'f2',
            key: 'flag_b',
            description: 'B',
            enabled: false,
            organizationOverride: { enabled: true },
          },
        ]),
      });
      useCases = new FeatureFlagsUseCases(repo);

      const result = await useCases.listResolvedForOrganization('org-1');

      expect(result).toEqual([
        { key: 'flag_a', description: 'A', enabled: true, isOverridden: false },
        { key: 'flag_b', description: 'B', enabled: true, isOverridden: true },
      ]);
    });
  });

  describe('setOverrideForOrganization / clearOverrideForOrganization', () => {
    it('lança AppError 404 ao tentar sobrescrever uma chave desconhecida', async () => {
      await expect(
        useCases.setOverrideForOrganization('org-1', 'flag_inexistente', true, 'user-1'),
      ).rejects.toMatchObject({ constructor: AppError, statusCode: 404 });
    });

    it('nunca altera o default global — só cria/atualiza o override da própria organização', async () => {
      repo = buildFakeRepository({
        findByKey: vi
          .fn()
          .mockResolvedValue({
            id: 'flag-1',
            key: 'bug_report_module',
            description: 'x',
            enabled: true,
          }),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await useCases.setOverrideForOrganization('org-1', 'bug_report_module', false, 'user-1');

      expect(repo.upsertOrganizationOverride).toHaveBeenCalledWith(
        'org-1',
        'flag-1',
        false,
        'user-1',
      );
    });

    it('clearOverrideForOrganization remove só o override da própria organização', async () => {
      repo = buildFakeRepository({
        findByKey: vi
          .fn()
          .mockResolvedValue({
            id: 'flag-1',
            key: 'bug_report_module',
            description: 'x',
            enabled: true,
          }),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await useCases.clearOverrideForOrganization('org-1', 'bug_report_module');

      expect(repo.deleteOrganizationOverride).toHaveBeenCalledWith('org-1', 'flag-1');
    });
  });
});

describe('DEC-06 — nascimento desligado e kill switch via env', () => {
  it('todas as flags de Eixo nascem desligadas; só bug_report_module nasce ligado', () => {
    for (const flag of FEATURE_FLAG_REGISTRY) {
      if (flag.key === 'bug_report_module') {
        expect(flag.enabledByDefault).toBe(true);
      } else {
        expect(flag.enabledByDefault, flag.key).toBe(false);
      }
    }
  });

  it('isFeatureFlagsKillSwitchActive só aceita 1/true', () => {
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: '1' })).toBe(true);
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: 'true' })).toBe(true);
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: '0' })).toBe(false);
    expect(isFeatureFlagsKillSwitchActive({})).toBe(false);
  });

  it('kill switch via env desliga isEnabled mesmo com override ligado', async () => {
    repo = buildFakeRepository({
      findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue({
        id: 'flag-1',
        key: 'BEHAVIORAL_ENGINE_ENABLED',
        description: 'x',
        enabled: true,
        organizationOverride: { enabled: true },
      }),
    });
    useCases = new FeatureFlagsUseCases(repo);
    process.env.FEATURE_FLAGS_KILL_SWITCH = '1';
    try {
      await expect(useCases.isEnabled('BEHAVIORAL_ENGINE_ENABLED', 'org-1')).resolves.toBe(false);
    } finally {
      delete process.env.FEATURE_FLAGS_KILL_SWITCH;
    }
  });

  it('kill switch via env desliga a lista resolvida', async () => {
    repo = buildFakeRepository({
      findAllWithOrganizationOverride: vi.fn().mockResolvedValue([
        { id: 'f1', key: 'flag_a', description: 'A', enabled: true, organizationOverride: null },
      ]),
    });
    useCases = new FeatureFlagsUseCases(repo);
    process.env.FEATURE_FLAGS_KILL_SWITCH = 'true';
    try {
      const result = await useCases.listResolvedForOrganization('org-1');
      expect(result[0].enabled).toBe(false);
    } finally {
      delete process.env.FEATURE_FLAGS_KILL_SWITCH;
    }
  });
});

describe('integridade do catálogo de flags (R3/R4)', () => {
  it('registro atual não tem problemas (bug_report_module é exceção declarada)', async () => {
    const { validateFeatureFlagRegistry } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    expect(validateFeatureFlagRegistry()).toEqual([]);
  });

  it('detecta duplicada, fora do padrão e sem descrição', async () => {
    const { validateFeatureFlagRegistry } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    const problems = validateFeatureFlagRegistry([
      { key: 'OK_FLAG', description: 'x', enabledByDefault: false, owner: '27 VIC', reviewBy: '2999-01-01' },
      { key: 'OK_FLAG', description: 'y', enabledByDefault: false, owner: '27 VIC', reviewBy: '2999-01-01' },
      { key: 'minuscula', description: 'z', enabledByDefault: false, owner: '27 VIC', reviewBy: '2999-01-01' },
      { key: 'SEM_DESCRICAO', description: ' ', enabledByDefault: false, owner: '27 VIC', reviewBy: '2999-01-01' },
    ]);
    expect(problems).toEqual([
      { key: 'OK_FLAG', problem: 'duplicada' },
      { key: 'minuscula', problem: 'fora_do_padrao' },
      { key: 'SEM_DESCRICAO', problem: 'sem_descricao' },
    ]);
  });

  it('findOrphanFlagKeys lista só chaves fora do catálogo, sem apagar nada', async () => {
    const { findOrphanFlagKeys } = await import('@/features/feature-flags/domain/FeatureFlag');
    expect(findOrphanFlagKeys(['bug_report_module', 'FLAG_MORTA', 'OUTRA_ORFA'])).toEqual([
      'FLAG_MORTA',
      'OUTRA_ORFA',
    ]);
  });
});

describe('rollout gradual determinístico fail-closed', () => {
  it('bucket é estável para a mesma flag+organização e fica em 0-99', async () => {
    const { rolloutBucket } = await import('@/features/feature-flags/domain/FeatureFlag');
    const a = rolloutBucket('BEHAVIORAL_ENGINE_ENABLED', 'org-1');
    expect(a).toBe(rolloutBucket('BEHAVIORAL_ENGINE_ENABLED', 'org-1'));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(100);
    expect(rolloutBucket('', 'org-1')).toBeNull();
    expect(rolloutBucket('FLAG', ' ')).toBeNull();
  });

  it('percentual 0 exclui todos, 100 inclui organização válida', async () => {
    const { isOrganizationInRollout } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    expect(isOrganizationInRollout('FLAG_X', 'org-1', 0)).toBe(false);
    expect(isOrganizationInRollout('FLAG_X', 'org-1', 100)).toBe(true);
  });

  it('percentual inválido ou entrada vazia nega (fail-closed)', async () => {
    const { isOrganizationInRollout } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    expect(isOrganizationInRollout('FLAG_X', 'org-1', Number.NaN)).toBe(false);
    expect(isOrganizationInRollout('FLAG_X', 'org-1', -1)).toBe(false);
    expect(isOrganizationInRollout('FLAG_X', 'org-1', 101)).toBe(false);
    expect(isOrganizationInRollout('', 'org-1', 100)).toBe(false);
    expect(isOrganizationInRollout('FLAG_X', '', 100)).toBe(false);
  });

  it('rollout é monotônico: quem entra em 10% continua em 50%', async () => {
    const { isOrganizationInRollout } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    for (let i = 0; i < 50; i += 1) {
      const org = `org-${i}`;
      if (isOrganizationInRollout('FLAG_X', org, 10)) {
        expect(isOrganizationInRollout('FLAG_X', org, 50)).toBe(true);
      }
    }
  });
});

describe('governança owner/reviewBy (R3)', () => {
  it('todas as flags do registro têm dono e revisão futura', async () => {
    const { FEATURE_FLAG_REGISTRY, validateFeatureFlagRegistry } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    for (const flag of FEATURE_FLAG_REGISTRY) {
      expect(flag.owner.trim(), flag.key).not.toBe('');
      expect(flag.reviewBy, flag.key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(validateFeatureFlagRegistry(FEATURE_FLAG_REGISTRY, '2026-12-16')).toEqual([]);
  });

  it('detecta sem_dono e revisao_vencida', async () => {
    const { validateFeatureFlagRegistry } = await import(
      '@/features/feature-flags/domain/FeatureFlag'
    );
    const problems = validateFeatureFlagRegistry(
      [
        { key: 'SEM_DONO', description: 'x', enabledByDefault: false, owner: ' ', reviewBy: '2999-01-01' },
        { key: 'VENCIDA', description: 'x', enabledByDefault: false, owner: '27 VIC', reviewBy: '2020-01-01' },
      ],
      '2026-12-16',
    );
    expect(problems).toEqual([
      { key: 'SEM_DONO', problem: 'sem_dono' },
      { key: 'VENCIDA', problem: 'revisao_vencida' },
    ]);
  });
});

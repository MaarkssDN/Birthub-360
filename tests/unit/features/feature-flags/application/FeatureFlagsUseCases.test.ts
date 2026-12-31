import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FeatureFlagsUseCases } from '@/features/feature-flags/application/FeatureFlagsUseCases';
import { AppError } from '@/shared/middlewares/errorHandler';
import type {
  FeatureFlagRepository,
  FeatureFlagRecord,
  OrganizationOverride,
} from '@/features/feature-flags/domain/FeatureFlag';
import { rolloutBucket } from '@/features/feature-flags/domain/rolloutBucket';

// Cobre a lógica de resolução (item 7 da governança de 12 requisitos — Feature Flags) e a
// evolução 2A+B1: kill-switch global > override da organização > rollout percentual
// determinístico > default global; chave desconhecida fail-closed.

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
          rolloutPercentage: null,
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
          rolloutPercentage: null,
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
          {
            id: 'f1',
            key: 'flag_a',
            description: 'A',
            enabled: true,
            rolloutPercentage: null,
            organizationOverride: null,
          },
          {
            id: 'f2',
            key: 'flag_b',
            description: 'B',
            enabled: false,
            rolloutPercentage: null,
            organizationOverride: { enabled: true },
          },
        ]),
      });
      useCases = new FeatureFlagsUseCases(repo);

      const result = await useCases.listResolvedForOrganization('org-1');

      expect(result).toEqual([
        {
          key: 'flag_a',
          description: 'A',
          enabled: true,
          isOverridden: false,
          source: 'default',
          rolloutPercentage: null,
        },
        {
          key: 'flag_b',
          description: 'B',
          enabled: true,
          isOverridden: true,
          source: 'override',
          rolloutPercentage: null,
        },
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
            rolloutPercentage: null,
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
            rolloutPercentage: null,
          }),
      });
      useCases = new FeatureFlagsUseCases(repo);

      await useCases.clearOverrideForOrganization('org-1', 'bug_report_module');

      expect(repo.deleteOrganizationOverride).toHaveBeenCalledWith('org-1', 'flag-1');
    });
  });

  describe('rollout percentual (2A) e kill-switch (B1)', () => {
    type FlagWithOverride = FeatureFlagRecord & {
      organizationOverride: OrganizationOverride | null;
    };

    function flagRecord(partial: Partial<FlagWithOverride> = {}): FlagWithOverride {
      return {
        id: 'flag-1',
        key: 'flag_rollout',
        description: 'x',
        enabled: false,
        rolloutPercentage: null,
        organizationOverride: null,
        ...partial,
      };
    }

    function useCasesWith(
      flag: FlagWithOverride,
      killSwitches: string[] = [],
    ): FeatureFlagsUseCases {
      repo = buildFakeRepository({
        findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue(flag),
        findAllWithOrganizationOverride: vi.fn().mockResolvedValue([flag]),
        findByKey: vi.fn().mockResolvedValue(flag),
      });
      return new FeatureFlagsUseCases(repo, killSwitches);
    }

    // Organizações sintéticas escolhidas pelo próprio bucket: uma dentro de 10% e uma fora
    // até de 50% — determinístico, sem depender de ids mágicos.
    function orgWithBucket(predicate: (bucket: number) => boolean): string {
      for (let i = 0; i < 10000; i += 1) {
        const orgId = `org-${i}`;
        if (predicate(rolloutBucket('flag_rollout', orgId))) return orgId;
      }
      throw new Error('nenhuma organização sintética satisfaz o predicado');
    }

    it('percentual null preserva o comportamento atual (default global)', async () => {
      const uc = useCasesWith(flagRecord({ enabled: true, rolloutPercentage: null }));

      await expect(uc.isEnabled('flag_rollout', 'org-1')).resolves.toBe(true);
      const [resolved] = await uc.listResolvedForOrganization('org-1');
      expect(resolved).toMatchObject({ enabled: true, source: 'default', rolloutPercentage: null });
    });

    it('percentual decide pela organização: dentro liga, fora desliga, source rollout', async () => {
      const insideOrg = orgWithBucket((bucket) => bucket < 10);
      const outsideOrg = orgWithBucket((bucket) => bucket >= 50);
      const uc = useCasesWith(flagRecord({ enabled: false, rolloutPercentage: 10 }));

      await expect(uc.isEnabled('flag_rollout', insideOrg)).resolves.toBe(true);
      await expect(uc.isEnabled('flag_rollout', outsideOrg)).resolves.toBe(false);

      const [resolvedInside] = await uc.listResolvedForOrganization(insideOrg);
      expect(resolvedInside).toMatchObject({
        enabled: true,
        source: 'rollout',
        rolloutPercentage: 10,
        isOverridden: false,
      });
    });

    it('fronteiras do percentual: 0 desliga todos e 100 liga todos, mesmo contra o default', async () => {
      const zero = useCasesWith(flagRecord({ enabled: true, rolloutPercentage: 0 }));
      const hundred = useCasesWith(flagRecord({ enabled: false, rolloutPercentage: 100 }));

      await expect(zero.isEnabled('flag_rollout', 'org-1')).resolves.toBe(false);
      await expect(hundred.isEnabled('flag_rollout', 'org-1')).resolves.toBe(true);
    });

    it('monotonicidade: organização dentro em 10% continua dentro em 50%', async () => {
      for (let i = 0; i < 200; i += 1) {
        const orgId = `org-${i}`;
        const at10 = useCasesWith(flagRecord({ rolloutPercentage: 10 }));
        const at50 = useCasesWith(flagRecord({ rolloutPercentage: 50 }));
        if (await at10.isEnabled('flag_rollout', orgId)) {
          await expect(at50.isEnabled('flag_rollout', orgId)).resolves.toBe(true);
        }
      }
    });

    it('override vence o percentual nos dois sentidos', async () => {
      const insideOrg = orgWithBucket((bucket) => bucket < 10);
      const outsideOrg = orgWithBucket((bucket) => bucket >= 50);

      // Dentro do rollout, mas override desliga.
      const overriddenOff = useCasesWith(
        flagRecord({ rolloutPercentage: 10, organizationOverride: { enabled: false } }),
      );
      await expect(overriddenOff.isEnabled('flag_rollout', insideOrg)).resolves.toBe(false);
      const [resolvedOff] = await overriddenOff.listResolvedForOrganization(insideOrg);
      expect(resolvedOff).toMatchObject({ source: 'override', isOverridden: true });

      // Fora do rollout, mas override liga (piloto manual de um tenant).
      const overriddenOn = useCasesWith(
        flagRecord({ rolloutPercentage: 10, organizationOverride: { enabled: true } }),
      );
      await expect(overriddenOn.isEnabled('flag_rollout', outsideOrg)).resolves.toBe(true);
    });

    it('kill-switch vence override, percentual e default; desligar restaura o estado anterior', async () => {
      const flag = flagRecord({
        enabled: true,
        rolloutPercentage: 100,
        organizationOverride: { enabled: true },
      });

      const killed = useCasesWith(flag, ['flag_rollout']);
      await expect(killed.isEnabled('flag_rollout', 'org-1')).resolves.toBe(false);
      const [resolvedKilled] = await killed.listResolvedForOrganization('org-1');
      // isOverridden continua significando só "existe override", mesmo sob kill-switch.
      expect(resolvedKilled).toMatchObject({
        enabled: false,
        source: 'kill-switch',
        isOverridden: true,
        rolloutPercentage: 100,
      });

      // Mesma flag, sem kill-switch: volta exatamente ao override anterior (nada foi apagado).
      const restored = useCasesWith(flag, []);
      await expect(restored.isEnabled('flag_rollout', 'org-1')).resolves.toBe(true);
      const [resolvedRestored] = await restored.listResolvedForOrganization('org-1');
      expect(resolvedRestored).toMatchObject({ enabled: true, source: 'override' });
    });

    it('kill-switch de outra chave não afeta esta flag', async () => {
      const uc = useCasesWith(flagRecord({ enabled: true }), ['outra_flag']);
      await expect(uc.isEnabled('flag_rollout', 'org-1')).resolves.toBe(true);
    });

    it('setOverride sob kill-switch grava o override mas devolve o efetivo desligado', async () => {
      const uc = useCasesWith(flagRecord({ enabled: false }), ['flag_rollout']);

      const result = await uc.setOverrideForOrganization('org-1', 'flag_rollout', true, 'user-1');

      expect(repo.upsertOrganizationOverride).toHaveBeenCalledWith(
        'org-1',
        'flag-1',
        true,
        'user-1',
      );
      expect(result).toMatchObject({ enabled: false, source: 'kill-switch', isOverridden: true });
    });

    it('clearOverride volta para o percentual, não só para o default', async () => {
      const insideOrg = orgWithBucket((bucket) => bucket < 10);
      const uc = useCasesWith(
        flagRecord({
          enabled: false,
          rolloutPercentage: 10,
          organizationOverride: { enabled: false },
        }),
      );

      const result = await uc.clearOverrideForOrganization(insideOrg, 'flag_rollout');

      expect(result).toMatchObject({
        enabled: true,
        source: 'rollout',
        isOverridden: false,
        rolloutPercentage: 10,
      });
    });

    it('syncRegistry rejeita percentual fora de 0–100 com erro explícito, sem upsert', async () => {
      for (const rolloutPercentage of [-1, 101, 10.5]) {
        repo = buildFakeRepository();
        const uc = new FeatureFlagsUseCases(repo, [], [
          {
            key: 'flag_rollout',
            description: 'x',
            enabledByDefault: false,
            rolloutPercentage,
          },
        ]);

        await expect(uc.syncRegistry()).rejects.toThrow(/rolloutPercentage inválido/);
        expect(repo.upsertCatalogEntry).not.toHaveBeenCalled();
      }
    });

    it('syncRegistry aceita percentual válido e ausência de percentual', async () => {
      repo = buildFakeRepository();
      const uc = new FeatureFlagsUseCases(repo, [], [
        { key: 'flag_a', description: 'A', enabledByDefault: false, rolloutPercentage: 10 },
        { key: 'flag_b', description: 'B', enabledByDefault: true },
      ]);

      await expect(uc.syncRegistry()).resolves.toBeUndefined();
      expect(repo.upsertCatalogEntry).toHaveBeenCalledTimes(2);
    });
  });
});

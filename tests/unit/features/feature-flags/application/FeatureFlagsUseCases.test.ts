import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  FeatureFlagsUseCases,
  isFeatureFlagsKillSwitchActive,
} from '@/features/feature-flags/application/FeatureFlagsUseCases';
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
      // RES-050 correção 1: kill-switch é validado contra o catálogo — o registro de teste
      // declara as chaves sintéticas usadas aqui.
      return new FeatureFlagsUseCases(repo, killSwitches, [
        { key: flag.key, description: 'x', enabledByDefault: true },
        { key: 'outra_flag', description: 'x', enabledByDefault: true },
      ]);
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

describe('RES-050 correções 1-5 (G4 delta Felipe 124)', () => {
  const record = (key: string, extra: object = {}) => ({
    id: `id-${key}`, key, description: 'x', enabled: true,
    rolloutPercentage: null, organizationOverride: null, ...extra,
  });

  it('correção 1: typo em FEATURE_KILL_SWITCHES aborta o boot visível', () => {
    expect(() => new FeatureFlagsUseCases(buildFakeRepository(), ['bug_report_modul']))
      .toThrow(/chave\(s\) desconhecida\(s\): bug_report_modul/);
    expect(() => new FeatureFlagsUseCases(buildFakeRepository(), ['bug_report_module']))
      .not.toThrow();
  });

  it('correções 2-3+5: resolução por origem, kill liga/desliga restaura, snapshot sem PII', async () => {
    const flags = [
      record('bug_report_module'),
      record('BEHAVIORAL_ENGINE_ENABLED', { rolloutPercentage: 100 }),
    ];
    const repo2 = buildFakeRepository({
      findAllWithOrganizationOverride: vi.fn().mockResolvedValue(flags),
      findByKeyWithOrganizationOverride: vi.fn().mockResolvedValue(null),
    });
    const semKill = new FeatureFlagsUseCases(repo2);
    const antes = await semKill.listResolvedForOrganization('org-1');
    expect(antes.map((f) => [f.key, f.enabled, f.source])).toEqual([
      ['bug_report_module', true, 'default'],
      ['BEHAVIORAL_ENGINE_ENABLED', true, 'rollout'],
    ]);
    await semKill.isEnabled('chave_inexistente', 'org-1');

    const comKill = new FeatureFlagsUseCases(repo2, ['bug_report_module']);
    const durante = await comKill.listResolvedForOrganization('org-1');
    expect(durante[0]).toMatchObject({ enabled: false, source: 'kill-switch' });

    const snap = semKill.getObservabilitySnapshot();
    expect(snap.killSwitchActive).toBe(false);
    expect(snap.resolutionsBySource).toMatchObject({ default: 1, rollout: 1 });
    expect(snap.rolloutResolutions).toEqual({ enabled: 1, disabled: 0 });
    expect(snap.unknownKeyHits).toBe(1);
    expect(JSON.stringify(snap)).not.toContain('org-1');
    // Epoch: mesma config = mesmo epoch (convergência); kill-switch muda o epoch.
    expect(new FeatureFlagsUseCases(repo2).getObservabilitySnapshot().configEpoch)
      .toBe(snap.configEpoch);
    expect(comKill.getObservabilitySnapshot().configEpoch).not.toBe(snap.configEpoch);
    expect(comKill.getObservabilitySnapshot()).toMatchObject({
      killSwitchActive: true, killSwitchKeys: ['bug_report_module'],
      resolutionsBySource: { 'kill-switch': 1 },
    });
  });

  it('correção 4: migração declara CHECK 0-100 em rolloutPercentage', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(
      'prisma/migrations/20261217010000_feature_flag_rollout_percentage_check/migration.sql',
      'utf8',
    );
    expect(sql).toContain('CHECK ("rolloutPercentage" IS NULL OR ("rolloutPercentage" >= 0 AND "rolloutPercentage" <= 100))');
  });

  it('syncRegistry repete upsert após P2028 transitório e propaga erro não-transitório', async () => {
    const upsert = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'P2028' }))
      .mockResolvedValue(undefined);
    const uc = new FeatureFlagsUseCases(
      buildFakeRepository({ upsertCatalogEntry: upsert }), [],
      [{ key: 'flag_a', description: 'A', enabledByDefault: true }],
    );
    await uc.syncRegistry();
    expect(upsert).toHaveBeenCalledTimes(2);

    const failing = new FeatureFlagsUseCases(
      buildFakeRepository({
        upsertCatalogEntry: vi.fn().mockRejectedValue(new Error('boom')),
      }), [],
      [{ key: 'flag_a', description: 'A', enabledByDefault: true }],
    );
    await expect(failing.syncRegistry()).rejects.toThrow('boom');
  });

  it('clearOverrideForOrganization com chave desconhecida lança 404 sem deletar', async () => {
    await expect(useCases.clearOverrideForOrganization('org-1', 'nope'))
      .rejects.toBeInstanceOf(AppError);
    expect(repo.deleteOrganizationOverride).not.toHaveBeenCalled();
  });
});


describe('DEC-06 reconciliado — kill-switch total OR por chave (R-08)', () => {
  const registry = [
    { key: 'flag_a', description: 'A', enabledByDefault: true },
    { key: 'flag_b', description: 'B', enabledByDefault: true },
  ];
  const record = (key: string, extra: object = {}) => ({
    id: `id-${key}`, key, description: 'x', enabled: true,
    rolloutPercentage: 100, organizationOverride: { enabled: true }, ...extra,
  });

  function build(global: boolean, keys: string[] = []) {
    const flags = [record('flag_a'), record('flag_b')];
    const repository = buildFakeRepository({
      findAllWithOrganizationOverride: vi.fn().mockResolvedValue(flags),
      findByKeyWithOrganizationOverride: vi.fn().mockImplementation(async (key: string) =>
        flags.find((f) => f.key === key) ?? null),
      findByKey: vi.fn().mockImplementation(async (key: string) =>
        flags.find((f) => f.key === key) ?? null),
    });
    return { repository, uc: new FeatureFlagsUseCases(repository, keys, registry, global) };
  }

  it('normalização: só 1/true ativam o total', () => {
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: '1' })).toBe(true);
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: ' TRUE ' })).toBe(true);
    expect(isFeatureFlagsKillSwitchActive({ FEATURE_FLAGS_KILL_SWITCH: '0' })).toBe(false);
    expect(isFeatureFlagsKillSwitchActive({})).toBe(false);
  });

  it.each([
    ['total', true, []],
    ['por chave', false, ['flag_a', 'flag_b']],
    ['ambos', true, ['flag_a', 'flag_b']],
  ] as const)('%s: list/isEnabled/set/clear consistentes, override preservado', async (_n, global, keys) => {
    const { repository, uc } = build(global, [...keys]);
    const list = await uc.listResolvedForOrganization('org-1');
    expect(list.map((f) => [f.enabled, f.source, f.isOverridden])).toEqual([
      [false, 'kill-switch', true],
      [false, 'kill-switch', true],
    ]);
    await expect(uc.isEnabled('flag_a', 'org-1')).resolves.toBe(false);
    await expect(uc.setOverrideForOrganization('org-1', 'flag_a', true, 'user-1'))
      .resolves.toMatchObject({ enabled: false, source: 'kill-switch', isOverridden: true });
    expect(repository.upsertOrganizationOverride).toHaveBeenCalled();
    await expect(uc.clearOverrideForOrganization('org-1', 'flag_a'))
      .resolves.toMatchObject({ enabled: false, source: 'kill-switch', isOverridden: false });
    expect(repository.deleteOrganizationOverride).toHaveBeenCalled();
    const snap = uc.getObservabilitySnapshot();
    expect(snap.killSwitchActive).toBe(true);
    expect(snap.globalKillSwitchActive).toBe(global);
    expect(snap.resolutionsBySource['kill-switch']).toBe(5);
  });

  it('desativar restaura override/rollout/default sem mutar catálogo', async () => {
    const { uc } = build(false);
    await expect(uc.isEnabled('flag_a', 'org-1')).resolves.toBe(true);
    expect(uc.getObservabilitySnapshot()).toMatchObject({
      killSwitchActive: false, globalKillSwitchActive: false,
    });
  });

  it('desconhecida fail-closed sob total: isEnabled false, set/clear 404 sem mutação', async () => {
    const { repository, uc } = build(true);
    await expect(uc.isEnabled('nope', 'org-1')).resolves.toBe(false);
    await expect(uc.setOverrideForOrganization('org-1', 'nope', true, 'user-1'))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(uc.clearOverrideForOrganization('org-1', 'nope'))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(repository.upsertOrganizationOverride).not.toHaveBeenCalled();
    expect(repository.deleteOrganizationOverride).not.toHaveBeenCalled();
    expect(uc.getObservabilitySnapshot().unknownKeyHits).toBe(1);
  });

  it('ORD052 #599: erro de infra P2021 em isEnabled resolve false sem lançar', async () => {
    const { repository, uc } = build(false);
    repository.findByKeyWithOrganizationOverride.mockRejectedValueOnce(
      Object.assign(new Error('table does not exist'), { code: 'P2021' }),
    );
    await expect(uc.isEnabled('flag_a', 'org-1')).resolves.toBe(false);
  });

  it('epoch/snapshot distinguem total ativo de inativo com mesmo catálogo/chaves', () => {
    const off = build(false).uc.getObservabilitySnapshot();
    const on = build(true).uc.getObservabilitySnapshot();
    expect(on.configEpoch).not.toBe(off.configEpoch);
    expect(on).toMatchObject({ killSwitchActive: true, globalKillSwitchActive: true, killSwitchKeys: [] });
    expect(JSON.stringify(on)).not.toContain('org-1');
  });
});

import { describe, expect, it } from 'vitest';
import type { FeatureFlagRepository } from '../../domain/FeatureFlag.js';
import { FeatureFlagsUseCases } from '../FeatureFlagsUseCases.js';

function repoWith(override: {
  enabled: boolean;
  updatedByUserId?: string | null;
  updatedByName?: string | null;
}): FeatureFlagRepository {
  return {
    upsertCatalogEntry: async () => {},
    findByKey: async () => null,
    findByKeyWithOrganizationOverride: async () => null,
    findAllWithOrganizationOverride: async () => [
      {
        id: 'flag-1',
        key: 'EXEMPLO',
        description: 'Flag de exemplo',
        enabled: false,
        organizationOverride: override,
      },
    ],
    upsertOrganizationOverride: async () => {},
    deleteOrganizationOverride: async () => {},
  };
}

describe('FeatureFlagsUseCases — updatedByName (RES-004)', () => {
  it('expõe o nome de quem alterou o override para a UI não mostrar o id', async () => {
    const useCases = new FeatureFlagsUseCases(
      repoWith({ enabled: true, updatedByUserId: 'user-1', updatedByName: 'Maria Admin' }),
    );
    const [flag] = await useCases.listResolvedForOrganization('org-1');
    expect(flag.updatedByName).toBe('Maria Admin');
    expect(flag.isOverridden).toBe(true);
  });

  it('mantém updatedByName ausente quando o autor foi removido', async () => {
    const useCases = new FeatureFlagsUseCases(
      repoWith({ enabled: true, updatedByUserId: 'user-removido', updatedByName: null }),
    );
    const [flag] = await useCases.listResolvedForOrganization('org-1');
    expect(flag.updatedByName).toBeUndefined();
  });
});

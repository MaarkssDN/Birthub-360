import { prisma } from '../../../lib/prisma.js';
import type {
  FeatureFlagDefinition,
  FeatureFlagRecord,
  FeatureFlagRepository,
  OrganizationOverride,
} from '../domain/FeatureFlag.js';

export class PrismaFeatureFlagRepository implements FeatureFlagRepository {
  async upsertCatalogEntry(flag: FeatureFlagDefinition): Promise<void> {
    await prisma.featureFlag.upsert({
      where: { key: flag.key },
      // Mudança de semântica declarada (fatia 2A): o update do boot passa a gravar também
      // `rolloutPercentage` — subir/baixar percentual é deploy revisado em PR, e remover o
      // campo do catálogo volta a flag ao default booleano no próximo boot. `enabled`
      // continua FORA do update de propósito: o default global só nasce no create e não é
      // reescrito a cada boot.
      update: {
        description: flag.description,
        rolloutPercentage: flag.rolloutPercentage ?? null,
      },
      create: {
        key: flag.key,
        description: flag.description,
        enabled: flag.enabledByDefault,
        rolloutPercentage: flag.rolloutPercentage ?? null,
      },
    });
  }

  async findByKey(key: string): Promise<FeatureFlagRecord | null> {
    return prisma.featureFlag.findUnique({ where: { key } });
  }

  async findByKeyWithOrganizationOverride(
    key: string,
    organizationId: string,
  ): Promise<(FeatureFlagRecord & { organizationOverride: OrganizationOverride | null }) | null> {
    const flag = await prisma.featureFlag.findUnique({
      where: { key },
      include: { organizationOverrides: { where: { organizationId } } },
    });
    if (!flag) return null;

    return { ...flag, organizationOverride: flag.organizationOverrides[0] ?? null };
  }

  async findAllWithOrganizationOverride(
    organizationId: string,
  ): Promise<Array<FeatureFlagRecord & { organizationOverride: OrganizationOverride | null }>> {
    const flags = await prisma.featureFlag.findMany({
      include: { organizationOverrides: { where: { organizationId } } },
      orderBy: { key: 'asc' },
    });

    return flags.map((flag) => ({
      ...flag,
      organizationOverride: flag.organizationOverrides[0] ?? null,
    }));
  }

  async upsertOrganizationOverride(
    organizationId: string,
    featureFlagId: string,
    enabled: boolean,
    updatedByUserId: string,
  ): Promise<void> {
    await prisma.organizationFeatureFlag.upsert({
      where: { organizationId_featureFlagId: { organizationId, featureFlagId } },
      update: { enabled, updatedByUserId },
      create: { organizationId, featureFlagId, enabled, updatedByUserId },
    });
  }

  async deleteOrganizationOverride(organizationId: string, featureFlagId: string): Promise<void> {
    await prisma.organizationFeatureFlag.deleteMany({
      where: { organizationId, featureFlagId },
    });
  }
}

import { describe, expect, it, vi } from 'vitest';
import { runDeduplicationJob } from '../../../../src/features/crm/jobs/deduplication.worker.js';

function group(tier: string, preselected: boolean) {
  return {
    memberIds: ['c1', 'c2'],
    tier,
    preselected,
    suggestedSurvivorId: 'c1',
    reasons: [],
    planHash: 'h',
    fingerprint: 'f',
    strongKeys: [],
    expiresAt: new Date().toISOString(),
    members: [],
  };
}

describe('runDeduplicationJob (Jade 1b passo 5 — candidatos, sem merge)', () => {
  it('varre por organização e resume grupos/tiers sem executar merge', async () => {
    const preview = vi.fn(async (organizationId: string) =>
      organizationId === 'org-a'
        ? { groups: [group('A', true), group('B', false), group('A', true)], truncated: false }
        : { groups: [], truncated: true },
    );
    const results = await runDeduplicationJob({
      listOrganizationIds: async () => ['org-a', 'org-b'],
      preview: preview as never,
    });
    expect(results).toEqual([
      {
        organizationId: 'org-a',
        candidateGroups: 3,
        preselectedGroups: 2,
        groupsByTier: { A: 2, B: 1 },
        truncated: false,
      },
      {
        organizationId: 'org-b',
        candidateGroups: 0,
        preselectedGroups: 0,
        groupsByTier: {},
        truncated: true,
      },
    ]);
    expect(preview).toHaveBeenCalledWith('org-a', { limit: 2000 });
  });

  it('falha numa org não para as demais, mas o job falha no fim (sem sucesso falso)', async () => {
    const preview = vi.fn(async (organizationId: string) => {
      if (organizationId === 'org-a') throw new Error('db indisponível');
      return { groups: [group('A', true)], truncated: false };
    });
    await expect(
      runDeduplicationJob({
        listOrganizationIds: async () => ['org-a', 'org-b'],
        preview: preview as never,
      }),
    ).rejects.toThrow(/org-a/);
    expect(preview).toHaveBeenCalledTimes(2);
  });
});

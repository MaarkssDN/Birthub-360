import { describe, expect, it, vi } from 'vitest';
import { expungeDeliveredForOrganizations } from '../expungeJob.js';

const NOW = new Date('2026-12-13T00:00:00.000Z');

describe('expurgo 30/90 em lote por organização', () => {
  it('falha numa organização não interrompe as demais e entra no resumo', async () => {
    const client = {
      listAllMessages: vi.fn(async (org: string) => {
        if (org === 'org-quebrada') throw new Error('svix indisponível');
        return [{ id: 'old-ok', timestamp: '2026-10-01T00:00:00.000Z' }];
      }),
      listAttempts: vi.fn(async () => ({ data: [{ id: 'a1', status: 0 }] })),
      bulkExpunge: vi.fn(async () => ({})),
    };
    const summary = await expungeDeliveredForOrganizations(
      client,
      ['org-a', 'org-quebrada', 'org-b'],
      NOW,
    );
    expect(summary.results.map((r) => r.organizationId)).toEqual(['org-a', 'org-b']);
    expect(summary.totalExpunged).toBe(2);
    expect(summary.failures).toEqual([
      { organizationId: 'org-quebrada', error: 'svix indisponível' },
    ]);
  });

  it('sem organizações, resumo vazio sem chamar o cliente', async () => {
    const client = {
      listAllMessages: vi.fn(async () => []),
      listAttempts: vi.fn(async () => ({ data: [] })),
      bulkExpunge: vi.fn(async () => ({})),
    };
    const summary = await expungeDeliveredForOrganizations(client, [], NOW);
    expect(summary).toEqual({ results: [], failures: [], totalExpunged: 0 });
    expect(client.listAllMessages).not.toHaveBeenCalled();
  });
});

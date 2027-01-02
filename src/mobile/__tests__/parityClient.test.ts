import { describe, expect, it, vi } from 'vitest';
import { CRM360_PARITY_ENDPOINT_MAP, MobileCrm360ParityClient } from '../index.js';

/**
 * N81 — Cliente de paridade mobile (86 Alana): as 7 capacidades do mapa têm
 * método; tenant vazio não chama o transporte; limit é saneado.
 */
describe('[86 · Alana] N81 MobileCrm360ParityClient', () => {
  it('cobre as 7 capacidades mapeadas, incluindo tarefas e inbox', async () => {
    const request = vi.fn().mockResolvedValue({ items: [] });
    const client = new MobileCrm360ParityClient({ request });

    await client.fetchOverview('tenant-1');
    await client.fetchLeadDetail({ tenantId: 'tenant-1', leadId: 'lead 1' });
    await client.fetchLeadTimeline({ tenantId: 'tenant-1', leadId: 'lead-1', limit: 20 });
    await client.fetchDealsPipeline('tenant-1');
    await client.fetchActivities({ tenantId: 'tenant-1', limit: 50 });
    await client.fetchCustomerHealthScore({ tenantId: 'tenant-1', leadId: 'lead-1' });
    await client.fetchInbox({ tenantId: 'tenant-1', limit: 50 });

    const paths = request.mock.calls.map((call) => call[0].path);
    expect(paths).toEqual([
      '/api/crm360/overview',
      '/api/crm360/leads/lead%201',
      '/api/crm360/leads/lead-1/timeline',
      '/api/crm360/deals/pipeline',
      '/api/crm360/activities',
      '/api/crm360/leads/lead-1/health-score',
      '/api/crm360/inbox',
    ]);
    expect(new Set(paths).size).toBe(Object.keys(CRM360_PARITY_ENDPOINT_MAP).length);
    expect(request.mock.calls.every((call) => call[0].tenantId === 'tenant-1')).toBe(true);
  });

  it('tenant vazio é erro claro e não chama o transporte (sem requisição fabricada)', async () => {
    const request = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request });
    await expect(client.fetchInbox({ tenantId: '  ' })).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    await expect(client.fetchActivities({ tenantId: '' })).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    await expect(client.fetchDealsPipeline('')).rejects.toThrow(/tenantId é obrigatório/);
    expect(request).not.toHaveBeenCalled();
  });

  it('limit é saneado para 1..100 e cursor vazio vira undefined', async () => {
    const request = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request });
    await client.fetchActivities({ tenantId: 'tenant-1', cursor: '  ', limit: 9999 });
    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/crm360/activities',
      tenantId: 'tenant-1',
      query: { cursor: undefined, limit: 100 },
    });
    await client.fetchInbox({ tenantId: 'tenant-1', limit: 0 });
    expect(request.mock.calls[1][0].query.limit).toBe(1);
  });
});

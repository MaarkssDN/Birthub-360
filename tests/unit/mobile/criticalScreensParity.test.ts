import { describe, expect, it, vi } from 'vitest';
import {
  CRM360_PARITY_ENDPOINT_MAP,
  MOBILE_CRITICAL_SCREENS,
  MobileCrm360ParityClient,
  resolveCrm360EndpointPath,
} from '../../../src/mobile/index.js';

/**
 * N81 — Paridade das telas críticas no mobile (82 Davi, Squad 80).
 * O mapa prometia 7 capacidades e o cliente só implementava 3; pipeline
 * existia, tarefas (activitiesFeed) e inbox (omnichannelInbox) não.
 * Dados 100% sintéticos; nenhum PII real.
 */
describe('[82 · Davi] N81 paridade das telas críticas (pipeline, tarefas, inbox)', () => {
  it('registro das telas críticas aponta para capacidade e aba canônicas', () => {
    expect(Object.keys(MOBILE_CRITICAL_SCREENS)).toEqual(['pipeline', 'tarefas', 'inbox']);
    expect(MOBILE_CRITICAL_SCREENS.pipeline).toEqual({ capability: 'dealsPipeline', tab: 'crm' });
    expect(MOBILE_CRITICAL_SCREENS.tarefas).toEqual({
      capability: 'activitiesFeed',
      tab: 'activities',
    });
    expect(MOBILE_CRITICAL_SCREENS.inbox).toEqual({
      capability: 'omnichannelInbox',
      tab: 'notifications',
    });
    for (const screen of Object.values(MOBILE_CRITICAL_SCREENS)) {
      expect(CRM360_PARITY_ENDPOINT_MAP[screen.capability]).toMatch(/^\/api\/crm360\//);
    }
  });

  it('cliente cobre as 7 capacidades do mapa, com tenant e paginação', async () => {
    const requestSpy = vi.fn().mockResolvedValue({ items: [] });
    const client = new MobileCrm360ParityClient({ request: requestSpy });

    await client.fetchOverview('tenant-m1');
    await client.fetchLeadDetail({ tenantId: 'tenant-m1', leadId: 'lead 42/x' });
    await client.fetchLeadTimeline({ tenantId: 'tenant-m1', leadId: 'lead-42', limit: 20 });
    await client.fetchDealsPipeline('tenant-m1');
    await client.fetchActivitiesFeed({ tenantId: 'tenant-m1', cursor: 'evt-9', limit: 50 });
    await client.fetchCustomerHealthScore({ tenantId: 'tenant-m1', leadId: 'lead-42' });
    await client.fetchOmnichannelInbox({ tenantId: 'tenant-m1', limit: 30 });

    expect(requestSpy.mock.calls.map(([params]) => params.path)).toEqual([
      '/api/crm360/overview',
      '/api/crm360/leads/lead%2042%2Fx',
      '/api/crm360/leads/lead-42/timeline',
      '/api/crm360/deals/pipeline',
      '/api/crm360/activities',
      '/api/crm360/leads/lead-42/health-score',
      '/api/crm360/inbox',
    ]);
    expect(requestSpy.mock.calls.every(([params]) => params.tenantId === 'tenant-m1')).toBe(true);
    expect(requestSpy).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/crm360/activities',
      tenantId: 'tenant-m1',
      query: { cursor: 'evt-9', limit: 50 },
    });
    expect(requestSpy).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/crm360/inbox',
      tenantId: 'tenant-m1',
      query: { cursor: undefined, limit: 30 },
    });
  });

  it('tenantId vazio falha visível e não chama o transporte (§26)', async () => {
    const requestSpy = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request: requestSpy });

    await expect(client.fetchDealsPipeline('  ')).rejects.toThrow(/tenantId é obrigatório/);
    await expect(client.fetchActivitiesFeed({ tenantId: '' })).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    await expect(client.fetchOmnichannelInbox({ tenantId: '' })).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('leadId vazio falha visível nas capacidades por lead', async () => {
    const requestSpy = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request: requestSpy });

    await expect(
      client.fetchLeadDetail({ tenantId: 'tenant-m1', leadId: ' ' }),
    ).rejects.toThrow(/leadId é obrigatório/);
    await expect(
      client.fetchCustomerHealthScore({ tenantId: 'tenant-m1', leadId: '' }),
    ).rejects.toThrow(/leadId é obrigatório/);
    expect(() => resolveCrm360EndpointPath('leadDetail')).toThrow(/leadId é obrigatório/);
    expect(requestSpy).not.toHaveBeenCalled();
  });
});

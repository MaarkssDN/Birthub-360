import { describe, expect, it, vi } from 'vitest';
import {
  CRM360_PARITY_ENDPOINT_MAP,
  MOBILE_CRITICAL_SCREENS,
  MobileCrm360ParityClient,
  clampMobileLimit,
  resolveCrm360EndpointPath,
} from '../../../src/mobile/index.js';

function makeClient() {
  const request = vi.fn().mockResolvedValue({ ok: true });
  return { request, client: new MobileCrm360ParityClient({ request }) };
}

describe('[80 · Navi] N81 paridade das telas críticas no mobile', () => {
  it('mapa só usa rotas reais (sem o prefixo inexistente /api/crm360)', () => {
    for (const path of Object.values(CRM360_PARITY_ENDPOINT_MAP)) {
      expect(path).not.toContain('/api/crm360');
      expect(path.startsWith('/api/')).toBe(true);
    }
    expect(CRM360_PARITY_ENDPOINT_MAP.dealsPipeline).toBe('/api/leads');
    expect(CRM360_PARITY_ENDPOINT_MAP.activitiesFeed).toBe('/api/activities');
    expect(CRM360_PARITY_ENDPOINT_MAP.omnichannelInbox).toBe('/api/whatsapp/conversations');
  });

  it('telas críticas apontam para pipeline, tarefas e inbox', () => {
    expect(MOBILE_CRITICAL_SCREENS).toEqual({
      pipeline: 'dealsPipeline',
      tarefas: 'activitiesFeed',
      inbox: 'omnichannelInbox',
    });
  });

  it('pipeline busca o board real com funil e limite limitado', async () => {
    const { request, client } = makeClient();
    await client.fetchDealsPipeline({ tenantId: 't1', funnel: 'vendas', limit: 5000 });
    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/leads',
      tenantId: 't1',
      query: { limit: 1000, funnel: 'vendas' },
    });
  });

  it('tarefas: lista o feed e conclui via PUT na rota real', async () => {
    const { request, client } = makeClient();
    await client.fetchActivitiesFeed({ tenantId: 't1' });
    expect(request).toHaveBeenLastCalledWith({
      method: 'GET',
      path: '/api/activities',
      tenantId: 't1',
      query: { limit: 50 },
    });
    await client.updateActivity({
      tenantId: 't1',
      activityId: 'act/1',
      changes: { status: 'DONE' },
    });
    expect(request).toHaveBeenLastCalledWith({
      method: 'PUT',
      path: '/api/activities/act%2F1',
      tenantId: 't1',
      body: { status: 'DONE' },
    });
  });

  it('inbox busca as conversas reais', async () => {
    const { request, client } = makeClient();
    await client.fetchOmnichannelInbox({ tenantId: 't1' });
    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/whatsapp/conversations',
      tenantId: 't1',
    });
  });

  it('detalhe codifica o leadId e timeline usa a rota unificada real', async () => {
    const { request, client } = makeClient();
    expect(resolveCrm360EndpointPath('leadDetail', { leadId: 'a/b' })).toBe('/api/leads/a%2Fb');
    await client.fetchLeadTimeline({ tenantId: 't1', leadId: 'lead-42', limit: 20 });
    expect(request).toHaveBeenLastCalledWith({
      method: 'GET',
      path: '/api/analytics/unified-timeline',
      tenantId: 't1',
      query: { search: 'lead-42', limit: 20 },
    });
  });

  it('tenantId vazio e atualização sem mudanças falham visivelmente', async () => {
    const { client } = makeClient();
    await expect(client.fetchOmnichannelInbox({ tenantId: '  ' })).rejects.toThrow(/tenantId/);
    await expect(
      client.updateActivity({ tenantId: 't1', activityId: 'a1', changes: {} }),
    ).rejects.toThrow(/changes/);
    expect(() => resolveCrm360EndpointPath('leadDetail')).toThrow(/leadId/);
  });

  it('clampMobileLimit limita e usa padrão para inválido', () => {
    expect(clampMobileLimit(undefined, 50, 200)).toBe(50);
    expect(clampMobileLimit(Number.NaN, 50, 200)).toBe(50);
    expect(clampMobileLimit(0, 50, 200)).toBe(1);
    expect(clampMobileLimit(999, 50, 200)).toBe(200);
    expect(clampMobileLimit(10.9, 50, 200)).toBe(10);
  });
});

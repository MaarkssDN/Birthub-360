import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubSpotCrmAdapter } from './hubspot.adapter.js';
import type { CrmConnectionConfig } from '../types.js';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const connection: CrmConnectionConfig = {
  id: 'conn-hs-1',
  organizationId: 'org-1',
  provider: 'hubspot',
  label: 'HubSpot Principal',
  auth: { type: 'oauth2', accessToken: 'fake-access-token' },
  enabled: true,
};

describe('HubSpotCrmAdapter', () => {
  const adapter = new HubSpotCrmAdapter();
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('declara suporte só a deal (HubSpot não tem objeto Lead separado)', () => {
    expect(adapter.supportedKinds).toEqual(['deal']);
  });

  it('rejeita testConnection com auth do tipo errado', async () => {
    await expect(adapter.testConnection({ type: 'webhook-url', url: 'https://x' })).rejects.toThrow(/oauth2/);
  });

  it('testConnection: sucesso quando o token é válido', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { hub_domain: 'minhaempresa.hubspot.com' }));
    const result = await adapter.testConnection(connection.auth);
    expect(result).toEqual({ ok: true, portalLabel: 'minhaempresa.hubspot.com' });
  });

  it('testConnection: falha quando o token é inválido', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { message: 'invalid token' }));
    const result = await adapter.testConnection(connection.auth);
    expect(result.ok).toBe(false);
  });

  it('listRecords sem filtro usa o endpoint de listagem simples (não /search)', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        results: [{ id: '123', properties: { dealname: 'Negócio A', dealstage: 'appointmentscheduled', pipeline: 'default' } }],
        paging: { next: { after: 'cursor-abc' } },
      }),
    );

    const result = await adapter.listRecords(connection, 'deal', {}, { limit: 20 });

    expect(fetchMock.mock.calls[0][0]).toContain('/crm/v3/objects/deals?');
    expect(result.nextCursor).toBe('cursor-abc');
    expect(result.records[0]).toMatchObject({
      kind: 'deal',
      externalId: '123',
      provider: 'hubspot',
      connectionId: 'conn-hs-1',
      title: 'Negócio A',
      stageId: 'appointmentscheduled',
      pipelineId: 'default',
    });
  });

  it('listRecords com filtro usa o endpoint de busca (/search) com filterGroups', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { results: [], paging: {} }));

    await adapter.listRecords(connection, 'deal', { stageId: 'closedwon' }, { limit: 10 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/crm/v3/objects/deals/search');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.filterGroups[0].filters).toEqual([{ propertyName: 'dealstage', operator: 'EQ', value: 'closedwon' }]);
  });

  it('upsertRecord sem externalId cria um deal novo via POST', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { id: '999', properties: { dealname: 'Novo Negócio' } }));
    const record = await adapter.upsertRecord(connection, 'deal', { title: 'Novo Negócio' });

    expect(record.externalId).toBe('999');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.hubapi.com/crm/v3/objects/deals');
    expect((init as RequestInit).method).toBe('POST');
  });

  it('upsertRecord com externalId atualiza via PATCH', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { id: '123', properties: { dealname: 'Atualizado' } }));
    const record = await adapter.upsertRecord(connection, 'deal', { externalId: '123', title: 'Atualizado' });

    expect(record.title).toBe('Atualizado');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.hubapi.com/crm/v3/objects/deals/123');
    expect((init as RequestInit).method).toBe('PATCH');
  });

  it('listPipelineStages achata pipelines em uma lista única de etapas com pipelineId', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        results: [
          { id: 'default', label: 'Vendas', stages: [{ id: 'appointmentscheduled', label: 'Reunião agendada' }] },
        ],
      }),
    );
    const stages = await adapter.listPipelineStages(connection, 'deal');
    expect(stages).toEqual([{ id: 'appointmentscheduled', name: 'Reunião agendada', pipelineId: 'default' }]);
  });

  it('parseWebhookEvent traduz um evento de criação de deal para o formato genérico', async () => {
    const event = await adapter.parseWebhookEvent(
      connection,
      [{ subscriptionType: 'deal.creation', objectId: 555, occurredAt: 1700000000000 }],
      {},
    );
    expect(event).toMatchObject({ provider: 'hubspot', connectionId: 'conn-hs-1', type: 'record.created', entityKind: 'deal', externalId: '555' });
  });

  it('parseWebhookEvent devolve null para um subscriptionType que não é de deal', async () => {
    const event = await adapter.parseWebhookEvent(connection, [{ subscriptionType: 'contact.creation', objectId: 1 }], {});
    expect(event).toBeNull();
  });
});

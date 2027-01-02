import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BitrixCrmAdapter } from './bitrix.adapter.js';
import type { CrmConnectionConfig } from '../types.js';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const connection: CrmConnectionConfig = {
  id: 'conn-1',
  organizationId: 'org-1',
  provider: 'bitrix',
  label: 'Bitrix Principal',
  auth: { type: 'webhook-url', url: 'https://example.bitrix24.com.br/rest/1/faketoken' },
  webhookSecret: 'super-secret-token',
  enabled: true,
};

describe('BitrixCrmAdapter', () => {
  const adapter = new BitrixCrmAdapter();
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('declara suporte a lead e deal', () => {
    expect(adapter.supportedKinds).toEqual(['lead', 'deal']);
  });

  it('testConnection: sucesso quando o webhook responde um perfil válido', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { result: { ID: '1' } }));
    const result = await adapter.testConnection(connection.auth);
    expect(result).toEqual({ ok: true, portalLabel: 'example.bitrix24.com.br' });
  });

  it('testConnection: falha quando o Bitrix devolve um erro no corpo (token revogado)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { error: 'INVALID_TOKEN', error_description: 'Token revogado' }));
    const result = await adapter.testConnection(connection.auth);
    expect(result).toEqual({ ok: false, message: 'Token revogado' });
  });

  it('listRecords: mapeia leads brutos do Bitrix para CrmRecord, incluindo campos UF_CRM_* como customFields', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          result: [
            {
              ID: '42',
              TITLE: 'Transportadora Exemplo',
              NAME: 'João',
              LAST_NAME: 'Silva',
              PHONE: [{ VALUE: '11999999999' }],
              EMAIL: [{ VALUE: 'joao@exemplo.com' }],
              STATUS_ID: 'NEW',
              SOURCE_ID: 'WEB',
              ASSIGNED_BY_ID: '7',
              UF_CRM_1700000000: 'valor-customizado',
            },
          ],
          next: 20,
          total: 100,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { result: [{ STATUS_ID: 'NEW', NAME: 'Novo' }] }));

    const result = await adapter.listRecords(connection, 'lead', {}, { limit: 10 });

    expect(result.nextCursor).toBe('20');
    expect(result.total).toBe(100);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      kind: 'lead',
      externalId: '42',
      provider: 'bitrix',
      connectionId: 'conn-1',
      title: 'Transportadora Exemplo',
      contactName: 'João Silva',
      phone: '11999999999',
      email: 'joao@exemplo.com',
      stageId: 'NEW',
      stageLabel: 'Novo',
      sourceId: 'WEB',
      assignedToExternalId: '7',
      customFields: { UF_CRM_1700000000: 'valor-customizado' },
    });
  });

  it('listRecords: rejeita um kind que o Bitrix não suporta', async () => {
    await expect(adapter.listRecords(connection, 'contact', {}, { limit: 10 })).rejects.toThrow(/não suporta/);
  });

  it('upsertRecord: cria um lead novo quando não há externalId, e relê o registro criado', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { result: '99' })) // crm.lead.add
      .mockResolvedValueOnce(jsonResponse(200, { result: { ID: '99', TITLE: 'Novo Lead' } })); // crm.lead.get

    const record = await adapter.upsertRecord(connection, 'lead', { title: 'Novo Lead' });

    expect(record.externalId).toBe('99');
    expect(record.title).toBe('Novo Lead');
    const addCall = fetchMock.mock.calls[0];
    expect(addCall[0]).toContain('crm.lead.add.json');
  });

  it('upsertRecord: atualiza um lead existente quando há externalId', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { result: true })) // crm.lead.update
      .mockResolvedValueOnce(jsonResponse(200, { result: { ID: '42', TITLE: 'Atualizado' } })); // crm.lead.get

    const record = await adapter.upsertRecord(connection, 'lead', { externalId: '42', title: 'Atualizado' });
    expect(record.title).toBe('Atualizado');
    expect(fetchMock.mock.calls[0][0]).toContain('crm.lead.update.json');
  });

  it('parseWebhookEvent: aceita um evento com o segredo correto e traduz para o formato genérico', async () => {
    const event = await adapter.parseWebhookEvent(
      connection,
      { event: 'ONCRMLEADUPDATE', data: { FIELDS: { ID: '42' } }, auth: { application_token: 'super-secret-token' } },
      {},
    );
    expect(event).toEqual({
      provider: 'bitrix',
      connectionId: 'conn-1',
      type: 'record.updated',
      entityKind: 'lead',
      externalId: '42',
      occurredAt: expect.any(String),
      raw: expect.anything(),
    });
  });

  it('parseWebhookEvent: rejeita um evento com o segredo errado (nunca lança, devolve null)', async () => {
    const event = await adapter.parseWebhookEvent(
      connection,
      { event: 'ONCRMLEADUPDATE', data: { FIELDS: { ID: '42' } }, auth: { application_token: 'segredo-errado' } },
      {},
    );
    expect(event).toBeNull();
  });

  it('parseWebhookEvent: devolve null para um tipo de evento desconhecido em vez de lançar', async () => {
    const event = await adapter.parseWebhookEvent(
      connection,
      { event: 'ONCRMCONTACTUPDATE', data: { FIELDS: { ID: '1' } }, auth: { application_token: 'super-secret-token' } },
      {},
    );
    expect(event).toBeNull();
  });

  it('rejeita webhook http/localhost (anti-SSRF mínimo) sem chamar a rede', async () => {
    const bad: CrmConnectionConfig = { ...connection, auth: { type: 'webhook-url', url: 'http://localhost:3000/rest/1/faketoken' } };
    await expect(adapter.listRecords(bad, 'lead', {}, { limit: 10 })).rejects.toThrow(/https pública/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('getRecord propaga 401 em vez de mascarar como inexistente', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'unauthorized' }));
    await expect(adapter.getRecord(connection, 'lead', '42')).rejects.toMatchObject({ statusCode: 401 });
  });
});

// HubSpotCrmAdapter — HubSpot CRM API v3 via OAuth2 (Bearer token).
//
// Escolhido como segundo provedor de propósito: modelo de auth (OAuth2 com
// refresh token) e modelo de paginação (cursor opaco `after`) são bem
// diferentes do Bitrix (webhook-url, paginação por offset numérico) — é
// exatamente o par que pressiona a interface `CrmAdapter` contra dois casos
// reais em vez de um só. Sem credencial real disponível neste processo para
// testar ponta a ponta — a forma das chamadas segue a documentação pública
// da API v3 (Deals/Contacts, Pipelines, Webhooks).
//
// `supportedKinds: ['deal']` — diferente do Bitrix, o HubSpot não distingue
// "lead" de "deal" como objetos separados no núcleo do CRM (lead é um
// estágio/propriedade dentro do funil de deal ou de contato, não um objeto
// à parte); modelar um "lead" aqui seria inventar uma distinção que a API
// não tem.

import type { CrmAdapter, CrmConnectionTestResult, CrmListFilters, CrmListResult, CrmPagination } from '../adapter.js';
import type { CrmAuthConfig, CrmConnectionConfig, CrmEntityKind, CrmFieldMapping, CrmPipelineStage, CrmRecord, CrmWebhookEvent } from '../types.js';
import { DefinitiveCrmError, resilientCrmFetch, TransientCrmError } from '../resilient-fetch.js';

const HUBSPOT_API_BASE = 'https://api.hubapi.com';

function requireAccessToken(auth: CrmAuthConfig): string {
  if (auth.type !== 'oauth2') {
    throw new Error('HubSpotCrmAdapter espera auth do tipo "oauth2".');
  }
  return auth.accessToken;
}

interface HubSpotError {
  message?: string;
  category?: string;
}

function parseHubSpotError(body: unknown): string | undefined {
  const err = body as HubSpotError | null;
  return err?.message;
}

async function callHubSpot<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  circuitKey?: string,
  options: { retryable?: boolean } = {},
): Promise<T> {
  return resilientCrmFetch<T>(
    (signal) =>
      fetch(`${HUBSPOT_API_BASE}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...init.headers },
        signal,
      }),
    { circuitKey, parseError: parseHubSpotError, retryable: options.retryable, isDefinitiveStatus: (s) => s === 401 || s === 403 || (s >= 400 && s < 500 && s !== 429) },
  );
}

interface HubSpotDealProperties {
  dealname?: string;
  amount?: string;
  dealstage?: string;
  pipeline?: string;
  hubspot_owner_id?: string;
  hs_lead_source?: string;
  createdate?: string;
  hs_lastmodifieddate?: string;
  [customProperty: string]: string | undefined;
}

interface HubSpotDealRaw {
  id: string;
  properties: HubSpotDealProperties;
  createdAt?: string;
  updatedAt?: string;
}

interface HubSpotListResponse<T> {
  results: T[];
  paging?: { next?: { after?: string } };
  total?: number;
}

const KNOWN_DEAL_PROPERTIES = ['dealname', 'amount', 'dealstage', 'pipeline', 'hubspot_owner_id', 'hs_lead_source', 'createdate', 'hs_lastmodifieddate'];

function mapToRecord(raw: HubSpotDealRaw, connectionId: string, stageLabel?: string): CrmRecord {
  const customFields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw.properties)) {
    if (!KNOWN_DEAL_PROPERTIES.includes(key) && value !== undefined) customFields[key] = value;
  }
  return {
    kind: 'deal',
    externalId: raw.id,
    provider: 'hubspot',
    connectionId,
    title: raw.properties.dealname ?? `Deal #${raw.id}`,
    stageId: raw.properties.dealstage,
    stageLabel: stageLabel ?? raw.properties.dealstage,
    pipelineId: raw.properties.pipeline,
    sourceId: raw.properties.hs_lead_source,
    assignedToExternalId: raw.properties.hubspot_owner_id,
    createdAt: raw.createdAt ?? raw.properties.createdate,
    updatedAt: raw.updatedAt ?? raw.properties.hs_lastmodifieddate,
    customFields,
    externalRaw: raw,
  };
}

export class HubSpotCrmAdapter implements CrmAdapter {
  readonly provider = 'hubspot';
  readonly supportedKinds: readonly CrmEntityKind[] = ['deal'];

  private assertSupportedKind(kind: CrmEntityKind): asserts kind is 'deal' {
    if (kind !== 'deal') throw new Error(`HubSpotCrmAdapter não suporta o tipo "${kind}" (só deal).`);
  }

  async testConnection(auth: CrmAuthConfig): Promise<CrmConnectionTestResult> {
    const accessToken = requireAccessToken(auth);
    try {
      // access-tokens/{token} devolve o hub_id/hub_domain sem gastar cota de nenhum objeto de CRM —
      // equivalente ao profile.json do Bitrix (valida a credencial sem tocar em dado de negócio).
      const res = await fetch(`${HUBSPOT_API_BASE}/oauth/v1/access-tokens/${encodeURIComponent(accessToken)}`);
      if (!res.ok) return { ok: false, message: `HubSpot respondeu HTTP ${res.status} ao validar o token.` };
      const data = (await res.json()) as { hub_domain?: string };
      return { ok: true, portalLabel: data.hub_domain };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao contatar o HubSpot.' };
    }
  }

  async listRecords(connection: CrmConnectionConfig, kind: CrmEntityKind, filters: CrmListFilters, pagination: CrmPagination): Promise<CrmListResult> {
    this.assertSupportedKind(kind);
    const accessToken = requireAccessToken(connection.auth);

    const params = new URLSearchParams({ limit: String(pagination.limit), properties: KNOWN_DEAL_PROPERTIES.join(',') });
    if (pagination.cursor) params.set('after', pagination.cursor);

    // Busca simples via search endpoint quando há filtro — list endpoint puro não filtra por texto.
    const hasFilters = !!(filters.search || filters.stageId || filters.assignedToExternalId || filters.customField);
    const data = hasFilters
      ? await callHubSpot<HubSpotListResponse<HubSpotDealRaw>>(
          accessToken,
          '/crm/v3/objects/deals/search',
          {
            method: 'POST',
            body: JSON.stringify({
              limit: pagination.limit,
              after: pagination.cursor,
              properties: KNOWN_DEAL_PROPERTIES,
              filterGroups: [
                {
                  filters: [
                    ...(filters.stageId ? [{ propertyName: 'dealstage', operator: 'EQ', value: filters.stageId }] : []),
                    ...(filters.assignedToExternalId ? [{ propertyName: 'hubspot_owner_id', operator: 'EQ', value: filters.assignedToExternalId }] : []),
                    ...(filters.customField ? [{ propertyName: filters.customField.semanticField, operator: 'EQ', value: filters.customField.value }] : []),
                  ],
                },
              ],
              ...(filters.search ? { query: filters.search } : {}),
            }),
          },
          connection.id,
        )
      : await callHubSpot<HubSpotListResponse<HubSpotDealRaw>>(accessToken, `/crm/v3/objects/deals?${params.toString()}`, {}, connection.id);

    return {
      records: data.results.map((raw) => mapToRecord(raw, connection.id)),
      nextCursor: data.paging?.next?.after ?? null,
      total: data.total,
    };
  }

  async getRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string): Promise<CrmRecord | null> {
    this.assertSupportedKind(kind);
    const accessToken = requireAccessToken(connection.auth);
    try {
      const raw = await callHubSpot<HubSpotDealRaw>(
        accessToken,
        `/crm/v3/objects/deals/${encodeURIComponent(externalId)}?properties=${KNOWN_DEAL_PROPERTIES.join(',')}`,
        {},
        connection.id,
      );
      return mapToRecord(raw, connection.id);
    } catch (err) {
      if (err instanceof TransientCrmError || (err instanceof DefinitiveCrmError && (err.statusCode === 401 || err.statusCode === 403))) throw err;
      return null;
    }
  }

  async upsertRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, record: Partial<CrmRecord> & { externalId?: string }): Promise<CrmRecord> {
    this.assertSupportedKind(kind);
    const accessToken = requireAccessToken(connection.auth);

    const properties: Record<string, string> = {
      ...(record.title ? { dealname: record.title } : {}),
      ...(record.stageId ? { dealstage: record.stageId } : {}),
      ...(record.pipelineId ? { pipeline: record.pipelineId } : {}),
      ...(record.sourceId ? { hs_lead_source: record.sourceId } : {}),
      ...Object.fromEntries(Object.entries(record.customFields ?? {}).map(([k, v]) => [k, String(v)])),
    };

    if (record.externalId) {
      const raw = await callHubSpot<HubSpotDealRaw>(
        accessToken,
        `/crm/v3/objects/deals/${encodeURIComponent(record.externalId)}`,
        { method: 'PATCH', body: JSON.stringify({ properties }) },
        connection.id,
      );
      return mapToRecord(raw, connection.id);
    }

    const raw = await callHubSpot<HubSpotDealRaw>(
      accessToken,
      '/crm/v3/objects/deals',
      { method: 'POST', body: JSON.stringify({ properties }) },
      connection.id,
      { retryable: false },
    );
    return mapToRecord(raw, connection.id);
  }

  async updateStage(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string, stageId: string): Promise<void> {
    this.assertSupportedKind(kind);
    const accessToken = requireAccessToken(connection.auth);
    await callHubSpot(
      accessToken,
      `/crm/v3/objects/deals/${encodeURIComponent(externalId)}`,
      { method: 'PATCH', body: JSON.stringify({ properties: { dealstage: stageId } }) },
      connection.id,
    );
  }

  async listPipelineStages(connection: CrmConnectionConfig, kind: CrmEntityKind): Promise<CrmPipelineStage[]> {
    this.assertSupportedKind(kind);
    const accessToken = requireAccessToken(connection.auth);
    const data = await callHubSpot<{ results: Array<{ id: string; label: string; stages: Array<{ id: string; label: string }> }> }>(
      accessToken,
      '/crm/v3/pipelines/deals',
      {},
      connection.id,
    );
    return data.results.flatMap((pipeline) => pipeline.stages.map((stage) => ({ id: stage.id, name: stage.label, pipelineId: pipeline.id })));
  }

  /**
   * HubSpot assina webhooks com HMAC-SHA256 sobre (método + URL + corpo + timestamp) usando o
   * "client secret" do app — diferente do token embutido no corpo que o Bitrix usa. Verificação
   * real de assinatura fica fora deste esboço (exige o corpo bruto, não o JSON já parseado, e o
   * client secret do app HubSpot, que não é parte de `CrmAuthConfig`); aqui só a tradução de
   * formato está implementada, para deixar claro o que falta antes de habilitar em produção.
   */
  async parseWebhookEvent(connection: CrmConnectionConfig, rawBody: unknown, _headers: Record<string, string>): Promise<CrmWebhookEvent | null> {
    const events = Array.isArray(rawBody) ? rawBody : [rawBody];
    const first = events[0] as { subscriptionType?: string; objectId?: number; occurredAt?: number } | undefined;
    if (!first?.subscriptionType?.startsWith('deal.')) return null;

    const typeMap: Record<string, CrmWebhookEvent['type']> = {
      'deal.creation': 'record.created',
      'deal.propertyChange': 'record.updated',
      'deal.deletion': 'record.deleted',
    };
    const type = typeMap[first.subscriptionType];
    if (!type || first.objectId == null) return null;

    return {
      provider: this.provider,
      connectionId: connection.id,
      type,
      entityKind: 'deal',
      externalId: String(first.objectId),
      occurredAt: first.occurredAt ? new Date(first.occurredAt).toISOString() : new Date().toISOString(),
      raw: rawBody,
    };
  }

  async getFieldMappings(_connection: CrmConnectionConfig, _kind: CrmEntityKind): Promise<CrmFieldMapping[]> {
    return [];
  }
}

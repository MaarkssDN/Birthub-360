// BitrixCrmAdapter — implementação própria e autocontida da API REST do
// Bitrix24 via webhook de entrada, usando `resilientCrmFetch`.
//
// IMPORTANTE: isto NÃO é um wrapper do código já existente em
// `Birthub-360/src/features/integrations/bitrix/*` — aquele código mora num
// repositório separado deste pacote, então não há como importá-lo daqui
// hoje. Esta é uma reimplementação fiel à mesma semântica REST (mesmos
// métodos `crm.lead.*`/`crm.deal.*`, mesma checagem de webhook de saída),
// pensada para ser substituída por uma delegação real ao serviço original
// quando o Birthub-360 for migrado para dentro deste monorepo (Onda 2 do
// plano de fusão) — o contrato (`CrmAdapter`) não muda nessa troca.
//
// `supportedKinds: ['lead', 'deal']` — o Bitrix é o único provedor conhecido
// deste pacote que precisa dos dois: Lead é lista plana de status (sem
// pipeline), Deal tem pipeline/etapa reais.

import { timingSafeEqual } from 'node:crypto';
import type { CrmAdapter, CrmConnectionTestResult, CrmListFilters, CrmListResult, CrmPagination } from '../adapter.js';
import type { CrmAuthConfig, CrmConnectionConfig, CrmEntityKind, CrmFieldMapping, CrmPipelineStage, CrmRecord, CrmWebhookEvent } from '../types.js';
import { DefinitiveCrmError, resilientCrmFetch, TransientCrmError } from '../resilient-fetch.js';

function requireWebhookUrl(auth: CrmAuthConfig): string {
  if (auth.type !== 'webhook-url') {
    throw new Error('BitrixCrmAdapter espera auth do tipo "webhook-url".');
  }
  let parsed: URL;
  try {
    parsed = new URL(auth.url);
  } catch {
    throw new Error('URL de webhook do Bitrix24 inválida.');
  }
  // Anti-SSRF mínimo do pacote isolado: só https público (a camada de integração
  // aplica o ssrfGuard completo do app antes de persistir a conexão).
  const host = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    throw new Error('URL de webhook do Bitrix24 deve ser https pública.');
  }
  return auth.url.endsWith('/') ? auth.url : `${auth.url}/`;
}

interface BitrixApiError {
  error?: string;
  error_description?: string;
}

function parseBitrixError(body: unknown): string | undefined {
  const err = body as BitrixApiError | null;
  return err?.error ? (err.error_description ?? err.error) : undefined;
}

async function callBitrix<T>(
  webhookUrl: string,
  connectionId: string,
  method: string,
  params: Record<string, unknown> = {},
  options: { retryable?: boolean } = {},
): Promise<T> {
  return resilientCrmFetch<T>(
    (signal) =>
      fetch(`${webhookUrl}${method}.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal,
      }),
    // circuitKey é o id da conexão — NUNCA a webhookUrl, que carrega o token
    // secreto e iria parar no log quando o circuito abrisse.
    { circuitKey: `bitrix:${connectionId}`, parseError: parseBitrixError, retryable: options.retryable },
  );
}

interface BitrixLeadOrDealRaw {
  ID: string;
  TITLE?: string;
  NAME?: string;
  LAST_NAME?: string;
  COMPANY_TITLE?: string;
  PHONE?: Array<{ VALUE: string }>;
  EMAIL?: Array<{ VALUE: string }>;
  STATUS_ID?: string;
  STAGE_ID?: string;
  CATEGORY_ID?: string;
  SOURCE_ID?: string;
  DATE_CREATE?: string;
  DATE_MODIFY?: string;
  ASSIGNED_BY_ID?: string;
  [ufCrmCode: string]: unknown;
}

function mapToRecord(raw: BitrixLeadOrDealRaw, kind: CrmEntityKind, connectionId: string, statusLabel?: string): CrmRecord {
  const customFields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('UF_CRM_')) customFields[key] = value;
  }
  return {
    kind,
    externalId: raw.ID,
    provider: 'bitrix',
    connectionId,
    title: raw.TITLE || raw.COMPANY_TITLE || [raw.NAME, raw.LAST_NAME].filter(Boolean).join(' ') || `#${raw.ID}`,
    contactName: [raw.NAME, raw.LAST_NAME].filter(Boolean).join(' ') || undefined,
    companyName: raw.COMPANY_TITLE,
    phone: raw.PHONE?.[0]?.VALUE,
    email: raw.EMAIL?.[0]?.VALUE,
    stageLabel: statusLabel,
    stageId: kind === 'deal' ? raw.STAGE_ID : raw.STATUS_ID,
    pipelineId: raw.CATEGORY_ID,
    sourceId: raw.SOURCE_ID,
    assignedToExternalId: raw.ASSIGNED_BY_ID,
    createdAt: raw.DATE_CREATE,
    updatedAt: raw.DATE_MODIFY,
    customFields,
    externalRaw: raw,
  };
}

const ENTITY_METHOD_PREFIX: Record<'lead' | 'deal', string> = { lead: 'crm.lead', deal: 'crm.deal' };

export class BitrixCrmAdapter implements CrmAdapter {
  readonly provider = 'bitrix';
  readonly supportedKinds: readonly CrmEntityKind[] = ['lead', 'deal'];

  private assertSupportedKind(kind: CrmEntityKind): asserts kind is 'lead' | 'deal' {
    if (kind !== 'lead' && kind !== 'deal') {
      throw new Error(`BitrixCrmAdapter não suporta o tipo "${kind}" (só lead/deal).`);
    }
  }

  async testConnection(auth: CrmAuthConfig): Promise<CrmConnectionTestResult> {
    const webhookUrl = requireWebhookUrl(auth);
    try {
      const res = await fetch(`${webhookUrl}profile.json`);
      if (!res.ok) return { ok: false, message: `Bitrix24 respondeu HTTP ${res.status}.` };
      const data = (await res.json().catch(() => null)) as BitrixApiError | null;
      if (!data || data.error) {
        return { ok: false, message: data?.error_description ?? 'Webhook rejeitado (token inválido/revogado).' };
      }
      return { ok: true, portalLabel: new URL(webhookUrl).hostname };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao contatar o Bitrix24.' };
    }
  }

  async listRecords(connection: CrmConnectionConfig, kind: CrmEntityKind, filters: CrmListFilters, pagination: CrmPagination): Promise<CrmListResult> {
    this.assertSupportedKind(kind);
    const webhookUrl = requireWebhookUrl(connection.auth);
    const prefix = ENTITY_METHOD_PREFIX[kind];

    const filter: Record<string, unknown> = {};
    if (filters.search) filter['%TITLE'] = filters.search;
    if (filters.stageId) filter[kind === 'deal' ? 'STAGE_ID' : 'STATUS_ID'] = filters.stageId;
    if (filters.assignedToExternalId) filter.ASSIGNED_BY_ID = filters.assignedToExternalId;
    if (filters.customField) filter[filters.customField.semanticField] = filters.customField.value;

    const start = pagination.cursor ? Number(pagination.cursor) : 0;
    const data = await callBitrix<{ result: BitrixLeadOrDealRaw[]; next?: number; total: number }>(webhookUrl, connection.id, `${prefix}.list`, {
      filter,
      start,
    });

    const statusLabels = await this.getStatusLabels(webhookUrl, connection.id, kind);
    const records = data.result
      .slice(0, pagination.limit)
      .map((raw) => mapToRecord(raw, kind, connection.id, statusLabels.get(kind === 'deal' ? (raw.STAGE_ID ?? '') : (raw.STATUS_ID ?? ''))));

    return { records, nextCursor: data.next != null ? String(data.next) : null, total: data.total };
  }

  async getRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string): Promise<CrmRecord | null> {
    this.assertSupportedKind(kind);
    const webhookUrl = requireWebhookUrl(connection.auth);
    try {
      const data = await callBitrix<{ result: BitrixLeadOrDealRaw }>(webhookUrl, connection.id, `${ENTITY_METHOD_PREFIX[kind]}.get`, { id: externalId });
      return mapToRecord(data.result, kind, connection.id);
    } catch (err) {
      // Não mascarar falha de auth/rede como "registro inexistente".
      if (err instanceof TransientCrmError || (err instanceof DefinitiveCrmError && (err.statusCode === 401 || err.statusCode === 403))) throw err;
      return null;
    }
  }

  async upsertRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, record: Partial<CrmRecord> & { externalId?: string }): Promise<CrmRecord> {
    this.assertSupportedKind(kind);
    const webhookUrl = requireWebhookUrl(connection.auth);
    const prefix = ENTITY_METHOD_PREFIX[kind];

    const fields: Record<string, unknown> = {
      TITLE: record.title,
      NAME: record.contactName,
      COMPANY_TITLE: record.companyName,
      ...(record.phone ? { PHONE: [{ VALUE: record.phone, VALUE_TYPE: 'WORK' }] } : {}),
      ...(record.email ? { EMAIL: [{ VALUE: record.email, VALUE_TYPE: 'WORK' }] } : {}),
      ...(record.sourceId ? { SOURCE_ID: record.sourceId } : {}),
      ...record.customFields,
    };

    if (record.externalId) {
      await callBitrix(webhookUrl, connection.id, `${prefix}.update`, { id: record.externalId, fields });
      const updated = await this.getRecord(connection, kind, record.externalId);
      if (!updated) throw new Error('Falha ao ler o registro logo após atualizá-lo no Bitrix24.');
      return updated;
    }

    const created = await callBitrix<{ result: string }>(webhookUrl, connection.id, `${prefix}.add`, { fields }, { retryable: false });
    const fresh = await this.getRecord(connection, kind, created.result);
    if (!fresh) throw new Error('Falha ao ler o registro logo após criá-lo no Bitrix24.');
    return fresh;
  }

  async updateStage(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string, stageId: string): Promise<void> {
    this.assertSupportedKind(kind);
    const webhookUrl = requireWebhookUrl(connection.auth);
    const field = kind === 'deal' ? 'STAGE_ID' : 'STATUS_ID';
    await callBitrix(webhookUrl, connection.id, `${ENTITY_METHOD_PREFIX[kind]}.update`, { id: externalId, fields: { [field]: stageId } });
  }

  async listPipelineStages(connection: CrmConnectionConfig, kind: CrmEntityKind): Promise<CrmPipelineStage[]> {
    this.assertSupportedKind(kind);
    const webhookUrl = requireWebhookUrl(connection.auth);
    // Lead não tem pipeline no Bitrix — devolve o status list plano (sem pipelineId).
    if (kind === 'lead') {
      const labels = await this.getStatusLabels(webhookUrl, connection.id, 'lead');
      return Array.from(labels.entries()).map(([id, name]) => ({ id, name }));
    }
    // Deal: ser fiel ao Bitrix real exigiria escolher um categoryId (crm.dealcategory.stage.list) —
    // aqui devolvemos as etapas do pipeline padrão ("0") como aproximação; um app real deve
    // primeiro listar `crm.dealcategory.list` e deixar quem configura a conexão escolher.
    const data = await callBitrix<{ result: Array<{ STATUS_ID: string; NAME: string }> }>(webhookUrl, connection.id, 'crm.dealcategory.stage.list', { id: 0 });
    return data.result.map((s) => ({ id: s.STATUS_ID, name: s.NAME, pipelineId: '0' }));
  }

  async parseWebhookEvent(connection: CrmConnectionConfig, rawBody: unknown, _headers: Record<string, string>): Promise<CrmWebhookEvent | null> {
    const body = rawBody as {
      event?: string;
      data?: { FIELDS?: { ID?: string } };
      auth?: { application_token?: string };
    } | null;
    if (!body?.event) return null;

    if (connection.webhookSecret) {
      const received = body.auth?.application_token ?? '';
      const a = Buffer.from(received);
      const b = Buffer.from(connection.webhookSecret);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    }

    const eventMap: Record<string, { kind: CrmEntityKind; type: CrmWebhookEvent['type'] }> = {
      ONCRMLEADADD: { kind: 'lead', type: 'record.created' },
      ONCRMLEADUPDATE: { kind: 'lead', type: 'record.updated' },
      ONCRMDEALADD: { kind: 'deal', type: 'record.created' },
      ONCRMDEALUPDATE: { kind: 'deal', type: 'record.updated' },
    };
    const mapped = eventMap[body.event];
    const externalId = body.data?.FIELDS?.ID;
    if (!mapped || !externalId) return null;

    return {
      provider: this.provider,
      connectionId: connection.id,
      type: mapped.type,
      entityKind: mapped.kind,
      externalId,
      occurredAt: new Date().toISOString(),
      raw: rawBody,
    };
  }

  async getFieldMappings(_connection: CrmConnectionConfig, _kind: CrmEntityKind): Promise<CrmFieldMapping[]> {
    // Sem armazenamento de configuração neste pacote — quem persiste `CrmConnectionConfig`
    // também persiste o mapeamento de campos por conexão (substitui o antigo BITRIX_FIELD_MAP
    // hardcoded) e injeta aqui quando essa camada existir.
    return [];
  }

  private async getStatusLabels(webhookUrl: string, connectionId: string, kind: 'lead' | 'deal'): Promise<Map<string, string>> {
    const entityId = kind === 'deal' ? 'DEAL_STAGE' : 'STATUS';
    const data = await callBitrix<{ result: Array<{ STATUS_ID: string; NAME: string }> }>(webhookUrl, connectionId, 'crm.status.list', {
      filter: { ENTITY_ID: entityId },
    });
    return new Map(data.result.map((s) => [s.STATUS_ID, s.NAME]));
  }
}

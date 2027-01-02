/**
 * BitrixCrmProvider — registra o Bitrix24 no fluxo genérico de CRM externo
 * (ExternalCrmConnection + ExternalCrmPanel), delegando ao adapter de
 * packages/crm-connector. A credencial é a URL do webhook de entrada,
 * guardada criptografada na config da conexão (campo webhookUrl; domain e
 * apiKey são aceitos como legado de formulário).
 */
import { BitrixCrmAdapter } from '../../../../packages/crm-connector/src/index.js';
import {
  type CrmConnectionConfig,
  type CrmProvider,
  handleValidateConnectionError,
  type NormalizedLead,
  registerCrmProvider,
} from '../shared/CrmProvider.js';
import { toConnectorAuth, toConnectorConnection } from '../shared/crmConnectorBridge.js';

const adapter = new BitrixCrmAdapter();

function connection(config: CrmConnectionConfig) {
  return toConnectorConnection({
    id: 'external-crm-bitrix',
    organizationId: '',
    provider: 'bitrix',
    label: 'Bitrix24',
    config,
  });
}

const BitrixCrmProvider: CrmProvider = {
  providerKey: 'bitrix',
  displayName: 'Bitrix24',
  authType: 'api_key',

  async listLeads(config, _lastImportedAt, cursor) {
    const page = await adapter.listRecords(connection(config), 'deal', {}, { cursor, limit: 50 });
    const leads: NormalizedLead[] = page.records.map((r) => ({
      externalId: r.externalId,
      name: r.contactName ?? r.title,
      email: r.email,
      phone: r.phone,
      company: r.companyName,
      title: r.title,
      stageLabel: r.stageLabel,
      source: r.sourceId,
    }));
    return { leads, nextCursor: page.nextCursor ?? undefined };
  },

  async pushLead(config, lead, externalId) {
    const record = await adapter.upsertRecord(connection(config), 'deal', {
      externalId,
      title: lead.title ?? lead.name,
      contactName: lead.name,
      email: lead.email,
      phone: lead.phone,
      companyName: lead.company,
    });
    return { externalId: record.externalId };
  },

  async validateConnection(config) {
    try {
      const result = await adapter.testConnection(toConnectorAuth('bitrix', config));
      return result.ok;
    } catch (error) {
      return handleValidateConnectionError(error, 'bitrix');
    }
  },
};

registerCrmProvider(BitrixCrmProvider);
export { BitrixCrmProvider };

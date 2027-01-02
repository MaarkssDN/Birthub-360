/**
 * Ponte entre as conexões persistidas (ExternalCrmConnection, config
 * criptografada pela extensão do Prisma) e os adapters de
 * packages/crm-connector. Credenciais nunca são logadas nem devolvidas:
 * só entram no adapter em memória.
 */
import {
  BitrixCrmAdapter,
  HubSpotCrmAdapter,
  type CrmAdapter,
  type CrmAuthConfig,
  type CrmConnectionConfig as ConnectorConnectionConfig,
} from '../../../../packages/crm-connector/src/index.js';
import type { CrmConnectionConfig } from './CrmProvider.js';
import { buildCrmMappingReport, type CrmMappingReport } from './crmMappingReport.js';

export const CONNECTOR_PROVIDERS = ['bitrix', 'hubspot'] as const;

export function getConnectorAdapter(provider: string): CrmAdapter | null {
  if (provider === 'bitrix') return new BitrixCrmAdapter();
  if (provider === 'hubspot') return new HubSpotCrmAdapter();
  return null;
}

/** Traduz a config persistida para a auth que o adapter espera. */
export function toConnectorAuth(provider: string, config: CrmConnectionConfig): CrmAuthConfig {
  if (provider === 'bitrix') {
    const url = config.webhookUrl ?? config.domain ?? config.apiKey;
    if (!url) throw new Error('Conexão Bitrix24 sem URL de webhook configurada.');
    return { type: 'webhook-url', url };
  }
  if (provider === 'hubspot') {
    const accessToken = config.accessToken ?? config.apiKey;
    if (!accessToken) throw new Error('Conexão HubSpot sem token configurado.');
    return { type: 'oauth2', accessToken, refreshToken: config.refreshToken, expiresAt: config.expiresAt };
  }
  throw new Error(`Provider sem adapter no conector de CRM: ${provider}`);
}

export function toConnectorConnection(input: {
  id: string;
  organizationId: string;
  provider: string;
  label: string;
  config: CrmConnectionConfig;
}): ConnectorConnectionConfig {
  return {
    id: input.id,
    organizationId: input.organizationId,
    provider: input.provider,
    label: input.label,
    auth: toConnectorAuth(input.provider, input.config),
    enabled: true,
  };
}

/**
 * Mapeia o CRM conectado (etapas do funil + amostra de registros) e gera o
 * relatório geral inicial. Somente leitura no CRM externo.
 */
export async function generateCrmMappingReport(
  connection: ConnectorConnectionConfig,
  sampleLimit = 200,
): Promise<CrmMappingReport> {
  const adapter = getConnectorAdapter(connection.provider);
  if (!adapter) throw new Error(`Provider sem adapter no conector de CRM: ${connection.provider}`);
  const kind = adapter.supportedKinds.includes('deal') ? 'deal' : adapter.supportedKinds[0];
  const [stages, page] = await Promise.all([
    adapter.listPipelineStages(connection, kind),
    adapter.listRecords(connection, kind, {}, { limit: sampleLimit }),
  ]);
  return buildCrmMappingReport({
    provider: connection.provider,
    stages,
    records: page.records,
    totalReported: page.total ?? null,
  });
}

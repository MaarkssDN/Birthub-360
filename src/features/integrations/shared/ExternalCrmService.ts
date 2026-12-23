/**
 * ExternalCrmService — Serviço de aplicação para gerenciar conexões com CRMs externos.
 * Usada pelas rotas da API e pela fila de sync.
 */

import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger.js';
import { type CrmConnectionConfig, getCrmProvider, listCrmProviders } from './CrmProvider.js';
import { parseCrmConnectionConfig } from './externalCrmConfigSchema.js';

// Ensure all providers are registered before use
import '../hubspot/HubspotProvider.js';
import '../pipedrive/PipedriveProvider.js';
import '../rdstation/RdStationProvider.js';
import '../monday/MondayProvider.js';

/**
 * Remove padrões de credencial de mensagens de erro de providers externos antes de persistir
 * em ExternalCrmSyncLog.errorDetails ou devolver ao caller — o body de erro do CRM pode ecoar
 * payload do registro (PII) e, em teoria, um token se o provider o refletir (auditoria
 * 2026-11-15, P2-07).
 */
function sanitizeProviderError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/api_token=[^&\s"']+/gi, 'api_token=***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/(token|api[_-]?key|secret|password)["']?\s*[:=]\s*["']?[^\s,"'}&]+/gi, '$1=***')
    .slice(0, 500);
}

/**
 * Resultado tipado da validação de credenciais de uma conexão existente.
 * Distingue os desfechos que a rota precisa mapear para HTTP sem recorrer
 * a 500 genérico: conexão ausente/cross-tenant (`not_found` → 404),
 * credencial recusada pelo provider (`invalid` → 400), provider
 * desconhecido ou config ilegível (`invalid_config` → 422) e sucesso
 * (`valid` → 200). Indisponibilidade do provider (rede/429/5xx) continua
 * lançando `CrmProviderUnavailableError` (→ 502) e falha de infraestrutura
 * (banco) continua lançando (→ 500).
 */
export type ValidateConnectionResult = 'valid' | 'invalid' | 'not_found' | 'invalid_config';

/**
 * Config de conexão com forma inválida (schema mínimo por provider) nos
 * caminhos que lançam em vez de retornar resultado tipado
 * (createConnection/importLeads/pushLead). Mensagem genérica de propósito:
 * nunca ecoa valor da config (segredo/tenant) para caller, log ou sync log.
 */
export class ExternalCrmInvalidConfigError extends Error {
  readonly code = 'INVALID_CONFIG' as const;

  constructor() {
    super('Configuração de conexão CRM externo inválida.');
    this.name = 'ExternalCrmInvalidConfigError';
  }
}

/**
 * Parse + schema mínimo da config persistida. JSON corrompido ou forma
 * inválida viram `ExternalCrmInvalidConfigError` — antes o cast direto
 * chamava o provider sem credencial utilizável e o erro resultante
 * mascarava defeito de configuração como falha do provider.
 */
function parsePersistedConfig(providerKey: string, rawConfig: string): CrmConnectionConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawConfig);
  } catch {
    throw new ExternalCrmInvalidConfigError();
  }
  const config = parseCrmConnectionConfig(providerKey, parsed);
  if (!config) throw new ExternalCrmInvalidConfigError();
  return config;
}

 * (`valid` → 200). Falha de infraestrutura (banco) continua lançando.
export interface CreateCrmConnectionInput {
  organizationId: string;
  provider: string;
  label: string;
  config: CrmConnectionConfig;
  inboundEventsEnabled?: boolean;
}

export const ExternalCrmService = {
  /**
   * List all available CRM providers that can be connected.
   */
  listAvailableProviders() {
    return listCrmProviders().map((p) => ({
      key: p.providerKey,
      name: p.displayName,
      authType: p.authType,
    }));
  },

  /**
   * List all active connections for an organization.
   */
  async listConnections(organizationId: string) {
    return prisma.externalCrmConnection.findMany({
      where: { organizationId },
      select: {
        id: true,
        provider: true,
        label: true,
        inboundEventsEnabled: true,
        createdAt: true,
        updatedAt: true,
        // NOTE: config is encrypted, do NOT include it in listings
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  /**
   * Create a new CRM connection. The `config` object (containing tokens/keys)
   * is encrypted at rest by the Prisma extension (piiFields.ts).
   */
  async createConnection(input: CreateCrmConnectionInput) {
    // Validate provider exists
    getCrmProvider(input.provider);

    // Schema mínimo na escrita: não persistir config que o /test depois
    // reprovaria como invalid_config. Sucesso grava a config original.
    if (!parseCrmConnectionConfig(input.provider, input.config)) {
      throw new ExternalCrmInvalidConfigError();
    }

    return prisma.externalCrmConnection.create({
      data: {
        organizationId: input.organizationId,
        provider: input.provider,
        label: input.label,
        config: JSON.stringify(input.config), // Encrypted by Prisma extension
        inboundEventsEnabled: input.inboundEventsEnabled ?? false,
      },
    });
  },

  /**
   * Delete a connection and all its sync rules/logs.
   */
  async deleteConnection(connectionId: string, organizationId: string) {
    return prisma.externalCrmConnection.deleteMany({
      where: { id: connectionId, organizationId },
    });
  },

  /**
   * Validate that an existing connection's credentials are still valid.
   */
  async validateConnection(
    connectionId: string,
    organizationId: string,
  ): Promise<ValidateConnectionResult> {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });

    // Ausente ou de outro tenant: mesmo desfecho, sem vazar existência cross-tenant.
    if (!conn) return 'not_found';

    let provider: ReturnType<typeof getCrmProvider>;
    let config: CrmConnectionConfig | null;
    try {
      provider = getCrmProvider(conn.provider);
      // Schema mínimo por provider: forma inválida (credencial ausente ou
      // de tipo errado) é invalid_config, não chamada sem credencial que
      // viraria 401 → "credenciais inválidas" (400 falso).
      config = parseCrmConnectionConfig(conn.provider, JSON.parse(conn.config));
    } catch {
      // Provider não registrado ou config corrompida é defeito de configuração
      // da conexão, não falha interna genérica — a rota responde 422.
      // Log sem o erro cru: o parse pode ecoar trecho da config (segredo).
      logger.error(
        { organizationId, connectionId, provider: conn.provider },
    let config: CrmConnectionConfig;
      config = JSON.parse(conn.config); // Decrypted by Prisma extension
    } catch (err) {
        { err, organizationId, connectionId, provider: conn.provider },
        '[external-crm] Configuração de conexão inválida para validação',
      );
      return 'invalid_config';
    }

    if (!config) {
      // Forma inválida pelo schema: mesmo desfecho 422, sem ecoar a config.
      logger.error(
        { organizationId, connectionId, provider: conn.provider },
        '[external-crm] Configuração de conexão inválida para validação',
      );
      return 'invalid_config';
    }

    // Fora do try: indisponibilidade do provider propaga como
    // CrmProviderUnavailableError para a rota responder 502, não 422/400.
    const isValid = await provider.validateConnection(config);
    return isValid ? 'valid' : 'invalid';
  },

  /**
   * Pull leads from a connected CRM and return normalized results.
   * Does NOT persist to the database — caller is responsible for upsert.
   *
   * NOTA (auditoria 2026-11-15, P1-01): ainda não existe importador que persista estes leads
   * (Lead + ExternalEntityLink + mapeamento de etapa — decisão de schema/domínio pendente com
   * Agentes 01/04). Por isso a rota POST /:id/sync responde 501 em vez de chamar este método e
   * reportar sucesso falso. Este método permanece como bloco de busca para o futuro importador.
   */
  async importLeads(connectionId: string, organizationId: string, cursor?: string) {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });

    if (!conn) throw new Error(`Connection ${connectionId} not found`);

    const provider = getCrmProvider(conn.provider);
    const config = parsePersistedConfig(conn.provider, conn.config);

    const rule = await prisma.externalCrmSyncRule.findFirst({
      where: { connectionId, active: true },
      orderBy: { createdAt: 'asc' },
    });

    const lastImportedAt = rule?.lastRunAt ?? null;

    return provider.listLeads(config, lastImportedAt, cursor);
  },

  /**
   * Push a lead to all active connections of the org that support outbound sync.
   * Used by the crm-outbound-sync queue worker.
   *
   * ONDA-022/P1-03 item 4 (PEND-119): `ExternalCrmStageMapping` (schema) permanece SEM
   * consumidor de propósito — decisão formal de "descontinuar a integração dedicada": o
   * mapeamento canônico de etapa hoje é `stageLabel`/`ExternalEntityLink` + `fieldMapping`
   * JSON da conexão, e nenhum provider (`CrmProvider.pushLead`) aceita stageId estruturado.
   * Ligar o modelo exigiria CRUD de mappings + tradução inbound/outbound por provider —
   * funcionalidade nova, não saneamento. O model fica no schema (sem migration destrutiva)
   * marcado como reservado; se um provider passar a expor pipelines/stages de verdade, a
   * retomada deve vir com spec própria.
   *
   *
   * Regras Onda 16 (Coordenador 00 / Agente 06):
   * 1. Conexões filtradas por status='active' E outboundEnabled=true.
   * 2. ID externo lido e gravado em ExternalEntityLink (fonte de verdade).
   * 3. ExternalCrmSyncLog gerado para auditoria.
   */
  async pushLeadToAllConnections(
    organizationId: string,
    leadId: string,
    normalizedLead: { name: string; amount?: number; stageLabel?: string },
  ) {
    const connections = await prisma.externalCrmConnection.findMany({
      where: {
        organizationId,
        status: 'active',
        outboundEnabled: true,
      },
    });

    const results = await Promise.allSettled(
      connections.map(async (conn) => {
        try {
          const provider = getCrmProvider(conn.provider);
          const config = parsePersistedConfig(conn.provider, conn.config);

          // Fonte de verdade estável: ExternalEntityLink
          const existingLink = await prisma.externalEntityLink.findUnique({
            where: {
              connectionId_entityType_internalId: {
                connectionId: conn.id,
                entityType: 'lead',
                internalId: leadId,
              },
            },
          });

          const externalIdToUse = existingLink?.externalId;

          const result = await provider.pushLead(
            config,
            { externalId: externalIdToUse ?? '', ...normalizedLead },
            externalIdToUse ?? undefined,
          );

          const now = new Date();

          // Grava/atualiza vínculo em ExternalEntityLink
          await prisma.externalEntityLink.upsert({
            where: {
              connectionId_externalType_externalId: {
                connectionId: conn.id,
                externalType: 'deal',
                externalId: result.externalId,
              },
            },
            update: {
              lastSyncedAt: now,
              lastDirection: 'outbound',
              internalId: leadId,
              entityType: 'lead',
            },
            create: {
              organizationId,
              connectionId: conn.id,
              entityType: 'lead',
              internalId: leadId,
              externalType: 'deal',
              externalId: result.externalId,
              lastSyncedAt: now,
              lastDirection: 'outbound',
            },
          });

          // Atualiza lastSyncAt da conexão
          await prisma.externalCrmConnection.update({
            where: { id: conn.id },
            data: { lastSyncAt: now },
          });

          // Auditoria em ExternalCrmSyncLog
          await prisma.externalCrmSyncLog.create({
            data: {
              organizationId,
              connectionId: conn.id,
              leadId,
              direction: 'outbound',
              status: 'success',
              entityType: 'lead',
              externalEntityId: result.externalId,
            },
          });

          return { provider: conn.provider, externalId: result.externalId };
        } catch (error) {
          // Auditoria 2026-11-15 (P1-02): antes, Promise.allSettled descartava o `reason` sem
          // log nem rastro — uma falha de provider era invisível e o job BullMQ nunca retentava.
          // Agora: log estruturado por conexão + ExternalCrmSyncLog 'failed' + rejection com
          // mensagem sanitizada (o contrato PromiseSettledResult[] é preservado para os callers).
          const sanitized = sanitizeProviderError(error);
          logger.error(
            {
              err: error,
              organizationId,
              connectionId: conn.id,
              provider: conn.provider,
              leadId,
            },
            '[external-crm] Falha ao enviar lead para CRM externo',
          );

          try {
            await prisma.externalCrmSyncLog.create({
              data: {
                organizationId,
                connectionId: conn.id,
                leadId,
                direction: 'outbound',
                status: 'failed',
                entityType: 'lead',
                errorDetails: sanitized,
              },
            });
          } catch (logError) {
            // Nunca deixar a falha de auditoria mascarar o erro original do provider.
            logger.error(
              { err: logError, organizationId, connectionId: conn.id, leadId },
              '[external-crm] Falha ao gravar ExternalCrmSyncLog de erro',
            );
          }

          throw new Error(sanitized);
        }
      }),
    );

    return results;
  },
};

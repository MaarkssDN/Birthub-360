/**
 * ExternalCrmService — Serviço de aplicação para gerenciar conexões com CRMs externos.
 * Usada pelas rotas da API e pela fila de sync.
 */

import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger.js';
import { type CrmConnectionConfig, getCrmProvider, listCrmProviders } from './CrmProvider.js';

// Ensure all providers are registered before use
import '../hubspot/HubspotProvider.js';
import '../pipedrive/PipedriveProvider.js';
import '../rdstation/RdStationProvider.js';
import '../monday/MondayProvider.js';
import '../bitrix/BitrixCrmProvider.js';
import { generateCrmMappingReport, getConnectorAdapter, toConnectorConnection } from './crmConnectorBridge.js';
import {
  buildPlatformProfile,
  planLeadImport,
  type InternalLeadStatus,
} from './crmPlatformProfile.js';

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
  async validateConnection(connectionId: string, organizationId: string): Promise<boolean> {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });

    if (!conn) return false;

    const provider = getCrmProvider(conn.provider);
    const config: CrmConnectionConfig = JSON.parse(conn.config); // Decrypted by Prisma extension

    return provider.validateConnection(config);
  },

  /**
   * Mapeia o CRM conectado (etapas + amostra) e gera o relatório geral
   * inicial via adapter de packages/crm-connector. Somente leitura; a
   * credencial descriptografada nunca sai do servidor. Retorna null quando
   * a conexão não existe no tenant ou o provider não tem adapter.
   */
  async getMappingReport(connectionId: string, organizationId: string) {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!conn || !getConnectorAdapter(conn.provider)) return null;
    const config: CrmConnectionConfig = JSON.parse(conn.config);
    return generateCrmMappingReport(
      toConnectorConnection({
        id: conn.id,
        organizationId,
        provider: conn.provider,
        label: conn.label,
        config,
      }),
    );
  },

  /**
   * Gera o mapeamento, PERSISTE o relatório + perfil da plataforma na
   * conexão (fieldMapping.crmMapping / fieldMapping.platformProfile,
   * preservando o de/para de campos existente) e grava o de/para de
   * etapas em ExternalCrmStageMapping. É a reconfiguração por cliente:
   * funil, fontes e status internos passam a refletir o CRM conectado.
   * Sem migration nova (schema existente). Donos: 54 Rita, 42 Lívia,
   * 11 Pietro (schema, handoff), 13 Nilo (tenant). Retorna null quando a
   * conexão não existe no tenant ou o provider não tem adapter.
   */
  async persistMappingReport(connectionId: string, organizationId: string) {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!conn || !getConnectorAdapter(conn.provider)) return null;
    const report = await this.getMappingReport(connectionId, organizationId);
    if (!report) return null;
    const profile = buildPlatformProfile(report);
    const existing =
      conn.fieldMapping && typeof conn.fieldMapping === 'object' && !Array.isArray(conn.fieldMapping)
        ? (conn.fieldMapping as Record<string, unknown>)
        : {};
    await prisma.$transaction(async (tx) => {
      await tx.externalCrmConnection.update({
        where: { id: conn.id },
        data: {
          fieldMapping: {
            ...existing,
            crmMapping: report,
            platformProfile: profile,
          } as never,
        },
      });
      for (const stage of profile.stages) {
        await tx.externalCrmStageMapping.upsert({
          where: {
            connectionId_externalPipelineId_externalStageId: {
              connectionId: conn.id,
              externalPipelineId: stage.externalPipelineId,
              externalStageId: stage.externalStageId,
            },
          },
          update: {
            externalStageLabel: stage.externalStageLabel,
            internalStatus: stage.internalStatus,
          },
          create: {
            organizationId,
            connectionId: conn.id,
            externalPipelineId: stage.externalPipelineId,
            externalStageId: stage.externalStageId,
            externalStageLabel: stage.externalStageLabel,
            internalStatus: stage.internalStatus,
          },
        });
      }
    });
    return { report, profile };
  },

  /** Perfil persistido da plataforma (null se o CRM ainda não foi mapeado). */
  async getPersistedPlatformProfile(connectionId: string, organizationId: string) {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
      select: { fieldMapping: true },
    });
    if (!conn) return null;
    const fm = conn.fieldMapping as Record<string, unknown> | null;
    return (fm?.platformProfile as Record<string, unknown> | undefined) ?? null;
  },

  /**
   * Importador inbound: busca páginas do provider e GRAVA Lead +
   * ExternalEntityLink na mesma transação por registro. Idempotência:
   * vínculo (connectionId, externalType, externalId) é a chave; reimportar
   * atualiza o mesmo Lead, nunca duplica. Payload idêntico (hash) é
   * contado como inalterado e não regrava. Donos: 28 Milo, 24 Ivo,
   * 41 Cadu, 59 Ruy (reconciliação). PII mínima: nome/contato/empresa do
   * registro importado ficam em Lead.customFields.externalCrm, que é o
   * dado que o cliente conectou para importar; nada vai para log.
   */
  async syncImport(connectionId: string, organizationId: string, maxPages = 10) {
    const conn = await prisma.externalCrmConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!conn) return null;
    const mappings = await prisma.externalCrmStageMapping.findMany({
      where: { connectionId, organizationId },
      select: { externalStageLabel: true, internalStatus: true },
    });
    const stageStatusByLabel = new Map<string, InternalLeadStatus>(
      mappings
        .filter((m) => m.externalStageLabel)
        .map((m) => [m.externalStageLabel as string, m.internalStatus as InternalLeadStatus]),
    );
    let cursor: string | undefined;
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;
    let fetched = 0;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.importLeads(connectionId, organizationId, cursor);
      fetched += result.leads.length;
      const { planned, skippedNoExternalId } = planLeadImport(result.leads, stageStatusByLabel);
      skipped += skippedNoExternalId;
      for (const item of planned) {
        const link = await prisma.externalEntityLink.findUnique({
          where: {
            connectionId_externalType_externalId: {
              connectionId,
              externalType: 'deal',
              externalId: item.lead.externalId,
            },
          },
        });
        if (link?.lastPayloadHash === item.hash) {
          unchanged += 1;
          continue;
        }
        const leadData = {
          organizationId,
          status: item.internalStatus,
          title: item.lead.title ?? item.lead.name,
          source: item.lead.source ?? conn.provider,
          amount: item.lead.amount,
          customFields: {
            externalCrm: {
              provider: conn.provider,
              externalId: item.lead.externalId,
              name: item.lead.name,
              email: item.lead.email,
              phone: item.lead.phone,
              company: item.lead.company,
              stageLabel: item.lead.stageLabel,
            },
          } as never,
        };
        await prisma.$transaction(async (tx) => {
          let leadId: string;
          if (link) {
            leadId = link.internalId;
            await tx.lead.update({ where: { id: leadId }, data: leadData });
          } else {
            const lead = await tx.lead.create({ data: leadData });
            leadId = lead.id;
          }
          await tx.externalEntityLink.upsert({
            where: {
              connectionId_externalType_externalId: {
                connectionId,
                externalType: 'deal',
                externalId: item.lead.externalId,
              },
            },
            update: {
              internalId: leadId,
              entityType: 'lead',
              lastSyncedAt: new Date(),
              lastDirection: 'inbound',
              lastPayloadHash: item.hash,
            },
            create: {
              organizationId,
              connectionId,
              entityType: 'lead',
              internalId: leadId,
              externalType: 'deal',
              externalId: item.lead.externalId,
              lastSyncedAt: new Date(),
              lastDirection: 'inbound',
              lastPayloadHash: item.hash,
            },
          });
        });
        if (link) updated += 1;
        else created += 1;
      }
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    const now = new Date();
    await prisma.externalCrmConnection.update({
      where: { id: connectionId },
      data: { lastSyncAt: now },
    });
    await prisma.externalCrmSyncLog.create({
      data: {
        organizationId,
        connectionId,
        direction: 'inbound',
        status: 'success',
        entityType: 'lead',
        payloadSnapshot: JSON.stringify({ fetched, created, updated, unchanged, skipped }),
      },
    });
    return { fetched, created, updated, unchanged, skipped, importedCount: created + updated };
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
    const config: CrmConnectionConfig = JSON.parse(conn.config);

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
          const config: CrmConnectionConfig = JSON.parse(conn.config);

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

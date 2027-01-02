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
import {
  generateCrmMappingReport,
  getConnectorAdapter,
  toConnectorConnection,
} from './crmConnectorBridge.js';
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
export function sanitizeProviderError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/api_token=[^&\s"']+/gi, 'api_token=***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/(token|api[_-]?key|secret|password)["']?\s*[:=]\s*["']?[^\s,"'}&]+/gi, '$1=***')
    .slice(0, 500);
}

/** Código de erro do Prisma (ex.: P2002/P2025) sem expor mensagem/body. */
function prismaErrorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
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
      conn.fieldMapping &&
      typeof conn.fieldMapping === 'object' &&
      !Array.isArray(conn.fieldMapping)
        ? (conn.fieldMapping as Record<string, unknown>)
        : {};
    await prisma.$transaction(async (tx) => {
      const connUpdated = await tx.externalCrmConnection.updateMany({
        where: { id: conn.id, organizationId },
        data: {
          fieldMapping: {
            ...existing,
            crmMapping: report,
            platformProfile: profile,
          } as never,
        },
      });
      if (connUpdated.count !== 1)
        throw new Error('Conexão fora do tenant ao persistir mapeamento');
      // Nunca atualizar mapping de outro tenant pela unique (connectionId,
      // pipeline, etapa): divergência de organizationId aborta sem tocar.
      const existingMappings = await tx.externalCrmStageMapping.findMany({
        where: { connectionId: conn.id },
        select: { id: true, organizationId: true, externalPipelineId: true, externalStageId: true },
      });
      if (existingMappings.some((m) => m.organizationId !== organizationId)) {
        throw new Error('Mapping de etapa com organizationId divergente');
      }
      // Limpa mappings obsoletos (etapa que sumiu do CRM) só no tenant.
      const keep = new Set(
        profile.stages.map((st) => `${st.externalPipelineId}|${st.externalStageId}`),
      );
      const obsoleteIds = existingMappings
        .filter((m) => !keep.has(`${m.externalPipelineId}|${m.externalStageId}`))
        .map((m) => m.id);
      if (obsoleteIds.length > 0) {
        await tx.externalCrmStageMapping.deleteMany({
          where: { id: { in: obsoleteIds }, connectionId: conn.id, organizationId },
        });
      }
      const byKey = new Map(
        existingMappings.map((m) => [`${m.externalPipelineId}|${m.externalStageId}`, m]),
      );
      for (const stage of profile.stages) {
        const found = byKey.get(`${stage.externalPipelineId}|${stage.externalStageId}`);
        if (found) {
          const upd = await tx.externalCrmStageMapping.updateMany({
            where: { id: found.id, connectionId: conn.id, organizationId },
            data: {
              externalStageLabel: stage.externalStageLabel,
              internalStatus: stage.internalStatus,
            },
          });
          if (upd.count !== 1) throw new Error('Mapping de etapa fora do tenant');
        } else {
          await tx.externalCrmStageMapping.create({
            data: {
              organizationId,
              connectionId: conn.id,
              externalPipelineId: stage.externalPipelineId,
              externalStageId: stage.externalStageId,
              externalStageLabel: stage.externalStageLabel,
              internalStatus: stage.internalStatus,
            },
          });
        }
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
    // orderBy determinístico: rótulo repetido entre pipelines resolve sempre
    // igual (primeiro na ordem pipeline/etapa vence), sem depender do banco.
    const mappings = await prisma.externalCrmStageMapping.findMany({
      where: { connectionId, organizationId },
      select: { externalStageLabel: true, internalStatus: true },
      orderBy: [{ externalPipelineId: 'asc' }, { externalStageId: 'asc' }],
    });
    const stageStatusByLabel = new Map<string, InternalLeadStatus>();
    for (const m of mappings) {
      if (m.externalStageLabel && !stageStatusByLabel.has(m.externalStageLabel)) {
        stageStatusByLabel.set(m.externalStageLabel, m.internalStatus as InternalLeadStatus);
      }
    }
    let cursor: string | undefined;
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;
    let fetched = 0;
    let errors = 0;
    let truncated = false;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.importLeads(connectionId, organizationId, cursor);
      fetched += result.leads.length;
      const { planned, skippedNoExternalId } = planLeadImport(result.leads, stageStatusByLabel);
      skipped += skippedNoExternalId;
      for (const item of planned) {
        // Falha isolada por registro (com 1 retry em corrida P2002/P2025):
        // um registro ruim nunca aborta o sync nem impede lastSyncAt/log.
        let outcome: 'created' | 'updated' | 'unchanged' | 'crossTenant' | 'error' = 'error';
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            outcome = await prisma.$transaction(async (tx) => {
              // Leitura do vínculo DENTRO da transação (sem check-then-act fora).
              const link = await tx.externalEntityLink.findUnique({
                where: {
                  connectionId_externalType_externalId: {
                    connectionId,
                    externalType: 'deal',
                    externalId: item.lead.externalId,
                  },
                },
              });
              // Cross-tenant: vínculo de outro tenant nunca é lido/atualizado.
              if (link && link.organizationId !== organizationId) return 'crossTenant' as const;
              // Lead só do tenant e não apagado; link órfão (Lead apagado ou
              // soft-deletado) recria o Lead e reaponta o vínculo abaixo.
              const existingLead = link
                ? await tx.lead.findFirst({
                    where: { id: link.internalId, organizationId, deletedAt: null },
                    select: { id: true, customFields: true, closedAt: true },
                  })
                : null;
              if (link && existingLead && link.lastPayloadHash === item.hash) {
                return 'unchanged' as const;
              }
              const isClosed =
                item.internalStatus === 'Negocios_Ganhos' ||
                item.internalStatus === 'Negocios_Perdidos';
              // Merge de customFields: preserva chaves locais alheias ao sync.
              const priorFields =
                existingLead?.customFields &&
                typeof existingLead.customFields === 'object' &&
                !Array.isArray(existingLead.customFields)
                  ? (existingLead.customFields as Record<string, unknown>)
                  : {};
              const leadData = {
                status: item.internalStatus,
                title: item.lead.title ?? item.lead.name,
                source: item.lead.source ?? conn.provider,
                amount: item.lead.amount,
                // Ganho/perdido fecha (preserva a 1ª data); reabrir limpa.
                closedAt: isClosed ? (existingLead?.closedAt ?? new Date()) : null,
                customFields: {
                  ...priorFields,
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
              let leadId: string;
              if (existingLead) {
                // Update escopado por tenant (organizationId nunca é movido).
                const upd = await tx.lead.updateMany({
                  where: { id: existingLead.id, organizationId, deletedAt: null },
                  data: leadData,
                });
                if (upd.count !== 1) {
                  // Apagado entre a leitura e o update: retry recria o Lead.
                  throw Object.assign(new Error('Lead sumiu durante o sync'), { code: 'P2025' });
                }
                leadId = existingLead.id;
              } else {
                const lead = await tx.lead.create({ data: { organizationId, ...leadData } });
                leadId = lead.id;
              }
              const linkData = {
                internalId: leadId,
                entityType: 'lead',
                lastSyncedAt: new Date(),
                lastDirection: 'inbound',
                lastPayloadHash: item.hash,
              };
              if (link) {
                const upd = await tx.externalEntityLink.updateMany({
                  where: { id: link.id, connectionId, organizationId },
                  data: linkData,
                });
                if (upd.count !== 1) {
                  throw Object.assign(new Error('Vínculo fora do tenant'), { code: 'P2025' });
                }
              } else {
                // Create (não upsert): corrida entre dois syncs gera P2002,
                // a transação inteira desfaz (sem Lead duplicado) e o retry
                // relê o vínculo vencedor e atualiza o mesmo Lead.
                await tx.externalEntityLink.create({
                  data: {
                    organizationId,
                    connectionId,
                    entityType: 'lead',
                    internalId: leadId,
                    externalType: 'deal',
                    externalId: item.lead.externalId,
                    lastSyncedAt: linkData.lastSyncedAt,
                    lastDirection: 'inbound',
                    lastPayloadHash: item.hash,
                  },
                });
              }
              return existingLead ? ('updated' as const) : ('created' as const);
            });
            break;
          } catch (error) {
            const code = prismaErrorCode(error);
            if (attempt === 0 && (code === 'P2002' || code === 'P2025')) continue;
            outcome = 'error';
            // Só código/IDs internos no log: nada de body/PII do provider.
            logger.error(
              { organizationId, connectionId, code: code ?? 'UNKNOWN' },
              '[external-crm] Falha isolada ao importar registro (sync segue)',
            );
          }
        }
        if (outcome === 'created') created += 1;
        else if (outcome === 'updated') updated += 1;
        else if (outcome === 'unchanged') unchanged += 1;
        else {
          errors += 1;
          if (outcome === 'crossTenant') {
            logger.error(
              { organizationId, connectionId, code: 'CROSS_TENANT_LINK' },
              '[external-crm] Vínculo de outro tenant ignorado no import',
            );
          }
        }
      }
      cursor = result.nextCursor;
      if (!cursor) break;
      // Restou página além do teto: truncamento explícito, nunca silencioso.
      if (page === maxPages - 1) truncated = true;
    }
    const now = new Date();
    await prisma.externalCrmConnection.updateMany({
      where: { id: connectionId, organizationId },
      data: { lastSyncAt: now },
    });
    await prisma.externalCrmSyncLog.create({
      data: {
        organizationId,
        connectionId,
        direction: 'inbound',
        status: errors > 0 ? 'partial' : 'success',
        entityType: 'lead',
        payloadSnapshot: JSON.stringify({
          fetched,
          created,
          updated,
          unchanged,
          skipped,
          errors,
          truncated,
        }),
      },
    });
    return {
      fetched,
      created,
      updated,
      unchanged,
      skipped,
      errors,
      truncated,
      importedCount: created + updated,
    };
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

          // Cross-tenant: vínculo existente de outro tenant nunca é sobrescrito.
          const linkByExternal = await prisma.externalEntityLink.findUnique({
            where: {
              connectionId_externalType_externalId: {
                connectionId: conn.id,
                externalType: 'deal',
                externalId: result.externalId,
              },
            },
            select: { organizationId: true },
          });
          if (linkByExternal && linkByExternal.organizationId !== organizationId) {
            throw new Error('Vínculo externo pertence a outro tenant');
          }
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

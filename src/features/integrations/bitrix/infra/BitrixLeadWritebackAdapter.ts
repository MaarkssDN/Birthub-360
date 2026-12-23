import { randomUUID } from 'node:crypto';
import { prisma } from '../../../../lib/prisma.js';
import type {
  BitrixLeadWritebackPort,
  BitrixWritebackOptions,
} from '../../../../shared/contracts/bitrixWriteback.contract.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { callBitrix } from '../service/client.js';
import { translateEnumFieldValues } from '../service/customFields.js';

/**
 * Implementação real de `BitrixLeadWritebackPort`.
 *
 * ONDA-027/PEND-137 — resolução de conexão FAIL-CLOSED. Antes desta correção o adapter usava
 * `findFirst({ orderBy: createdAt asc })`: numa organização com mais de um portal Bitrix, o
 * writeback do Copiloto IA gravava `UF_CRM_*` no portal mais antigo, mesmo quando o registro
 * (`bitrixLeadId`/`bitrixCompanyId`/`bitrixContactId`) tinha nascido em outro — corrupção
 * silenciosa de dados no CRM errado. Agora a conexão de destino precisa ser INEQUÍVOCA:
 *
 *  1. `options.connectionId` explícito → deve pertencer à organização; se não existir/pertencer
 *     a outro tenant, erro — nunca cai para outra conexão.
 *  2. Evidência de sync (`BitrixSyncLog`): para `entityType: 'lead'`, o log registra qual
 *     `connectionId` tocou cada `bitrixRecordId`. Exatamente UMA conexão distinta nas
 *     evidências → é ela. Mais de uma → ambíguo, erro.
 *     (`company`/`contact` não têm evidência por registro: `bitrixRecordId` do log só recebe
 *     ids de lead/deal — um id de company poderia colidir numericamente com um deal de outro
 *     portal, então NÃO se consulta evidência para eles.)
 *  3. Sem evidência: só prossegue quando a organização tem EXATAMENTE UMA `BitrixConnection`
 *     (a associação é inequívoca por eliminação). Zero → erro "não configurada"; múltiplas →
 *     erro explícito exigindo `connectionId`. O antigo fallback silencioso foi removido.
 */
export class BitrixLeadWritebackAdapter implements BitrixLeadWritebackPort {
  private async resolveWebhookUrl(
    organizationId: string,
    hint: {
      connectionId?: string;
      entityType: 'lead' | 'company' | 'contact';
      bitrixRecordId: string;
    },
  ): Promise<string> {
    // 1) Conexão explícita — validada contra o tenant, sem fallback.
    if (hint.connectionId) {
      const connection = await prisma.bitrixConnection.findFirst({
        where: { id: hint.connectionId, organizationId },
        select: { webhookUrl: true },
      });
      if (!connection) {
        throw new AppError(
          'A conexão Bitrix24 informada não existe ou não pertence a esta organização — writeback recusado.',
          409,
        );
      }
      return connection.webhookUrl;
    }

    // 2) Evidência de sync por registro — somente para leads (ver docblock acima).
    if (hint.entityType === 'lead') {
      const logs = await prisma.bitrixSyncLog.findMany({
        where: {
          organizationId,
          entityType: 'lead',
          bitrixRecordId: hint.bitrixRecordId,
          connectionId: { not: null },
        },
        select: { connectionId: true },
        distinct: ['connectionId'],
      });
      const evidenceConnectionIds = [
        ...new Set(logs.map((l) => l.connectionId).filter((id): id is string => id !== null)),
      ];
      if (evidenceConnectionIds.length > 1) {
        throw new AppError(
          `O registro Bitrix ${hint.bitrixRecordId} tem histórico de sync em mais de uma conexão — writeback recusado por ambiguidade. Informe a conexão explicitamente.`,
          409,
        );
      }
      if (evidenceConnectionIds.length === 1) {
        const connection = await prisma.bitrixConnection.findFirst({
          where: { id: evidenceConnectionIds[0], organizationId },
          select: { webhookUrl: true },
        });
        if (connection) return connection.webhookUrl;
        // A conexão evidenciada não existe mais — cai para a etapa 3 em vez de adivinhar.
      }
    }

    // 3) Sem evidência por registro: só uma conexão na org torna a associação inequívoca.
    const connections = await prisma.bitrixConnection.findMany({
      where: { organizationId },
      select: { webhookUrl: true },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });
    if (connections.length === 0) {
      throw new AppError(
        'Nenhuma conexão Bitrix24 configurada para esta organização (Configurações > Integrações).',
        409,
      );
    }
    if (connections.length > 1) {
      throw new AppError(
        'Esta organização tem múltiplas conexões Bitrix24 e não foi possível determinar inequivocamente qual portal contém este registro — writeback recusado para não gravar no portal errado. Informe a conexão explicitamente.',
        409,
      );
    }
    return connections[0].webhookUrl;
  }

  async updateLeadFields(
    organizationId: string,
    bitrixLeadId: string,
    fields: Record<string, string>,
    options?: BitrixWritebackOptions,
  ): Promise<void> {
    const webhookUrl = await this.resolveWebhookUrl(organizationId, {
      connectionId: options?.connectionId,
      entityType: 'lead',
      bitrixRecordId: bitrixLeadId,
    });
    const translatedFields = await this.translateOrThrow(webhookUrl, 'lead', fields);
    await callBitrix(
      webhookUrl,
      'crm.lead.update',
      { id: bitrixLeadId, fields: translatedFields },
      { correlationId: randomUUID() },
    );
  }

  async updateCompanyFields(
    organizationId: string,
    bitrixCompanyId: string,
    fields: Record<string, string>,
    options?: BitrixWritebackOptions,
  ): Promise<void> {
    const webhookUrl = await this.resolveWebhookUrl(organizationId, {
      connectionId: options?.connectionId,
      entityType: 'company',
      bitrixRecordId: bitrixCompanyId,
    });
    const translatedFields = await this.translateOrThrow(webhookUrl, 'company', fields);
    await callBitrix(
      webhookUrl,
      'crm.company.update',
      { id: bitrixCompanyId, fields: translatedFields },
      { correlationId: randomUUID() },
    );
  }

  async updateContactFields(
    organizationId: string,
    bitrixContactId: string,
    fields: Record<string, string>,
    options?: BitrixWritebackOptions,
  ): Promise<void> {
    const webhookUrl = await this.resolveWebhookUrl(organizationId, {
      connectionId: options?.connectionId,
      entityType: 'contact',
      bitrixRecordId: bitrixContactId,
    });
    const translatedFields = await this.translateOrThrow(webhookUrl, 'contact', fields);
    await callBitrix(
      webhookUrl,
      'crm.contact.update',
      { id: bitrixContactId, fields: translatedFields },
      { correlationId: randomUUID() },
    );
  }

  // Campo enumeration espera ID, não texto: traduz contra o portal de destino e recusa
  // (fail-closed) o que não traduz, em vez de a API aceitar e não gravar nada.
  private async translateOrThrow(
    webhookUrl: string,
    entity: 'lead' | 'company' | 'contact',
    fields: Record<string, string>,
  ): Promise<Record<string, string>> {
    const { fields: translated, untranslated } = await translateEnumFieldValues(
      webhookUrl,
      entity,
      fields,
    );
    if (untranslated.length > 0) {
      throw new AppError(
        `Writeback recusado: campo(s) sem correspondência no portal Bitrix24 (${untranslated.join(', ')}). Confira o mapeamento do Copiloto.`,
        422,
      );
    }
    return translated;
  }
}

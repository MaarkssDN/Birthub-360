import { timingSafeEqual } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import express, { type Request, type Response, Router } from 'express';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import type { BitrixWebhookEventPayload } from '../../../shared/contracts/domainEventMesh.contract.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import {
  claimWebhookDelivery,
  releaseWebhookDelivery,
  validateWebhookTimestamp,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';
import { webhookPostOnly } from '../shared/webhookMethodGuard.js';
import {
  type BitrixWebhookJobData,
  createBitrixWebhookWorker as buildQueueWorker,
  enqueueBitrixWebhookEvent,
} from './bitrixWebhook.queue.js';
import { callBitrix } from './service/client.js';
import { applyInboundCustomFields, resolveEnumMaps } from './service/customFields.js';
import { bitrixSyncFailuresTotal } from './service/metrics.js';

// ── Webhook de ENTRADA (Bitrix → Atlas, "исходящий вебхук" no admin do portal) ──────────────────
//
// Antes desta rota, a sincronização Bitrix→Atlas era 100% poll (import manual + regra automática
// a cada 15 min, ver syncRules.ts) — nunca push. Esta rota é opt-in por conexão
// (BitrixConnection.inboundEventsEnabled, desligado por padrão) e propositalmente ESTREITA em
// escopo: ela só ATUALIZA leads/negócios JÁ IMPORTADOS (por bitrixLeadId/bitrixDealId existente),
// nunca cria um novo a partir de um evento cru — a mesma razão documentada em leads.ts pra
// importação nunca ser automática por padrão (o portal mistura prospecção real com notificações
// automáticas; um evento de webhook sozinho não tem contexto suficiente pra decidir se vale a
// pena virar um Lead novo no Atlas). Isso também fecha por construção o risco de loop
// Bitrix→webhook→Atlas→push→Bitrix→webhook: esta rota NUNCA chama pushLeadToBitrix/
// exportLeadToBitrixNow, só grava campos localmente.

const SUPPORTED_EVENTS: Record<
  string,
  {
    entity: 'lead' | 'deal';
    idField: 'bitrixLeadId' | 'bitrixDealId';
    action: 'upsert' | 'delete';
  }
> = {
  ONCRMLEADADD: { entity: 'lead', idField: 'bitrixLeadId', action: 'upsert' },
  ONCRMLEADUPDATE: { entity: 'lead', idField: 'bitrixLeadId', action: 'upsert' },
  ONCRMDEALADD: { entity: 'deal', idField: 'bitrixDealId', action: 'upsert' },
  ONCRMDEALUPDATE: { entity: 'deal', idField: 'bitrixDealId', action: 'upsert' },
  // Sem tratar DELETE, o lead local seguia "synced" apontando para um registro que não
  // existe mais no portal — todo push outbound falhava para sempre e o drift scan
  // reportava missing-remote eterno. O registro local NÃO é apagado (anti-destruição):
  // só desvincula o ID do Bitrix e marca o motivo.
  ONCRMLEADDELETE: { entity: 'lead', idField: 'bitrixLeadId', action: 'delete' },
  ONCRMDEALDELETE: { entity: 'deal', idField: 'bitrixDealId', action: 'delete' },
};

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // timingSafeEqual exige buffers do mesmo tamanho — um mismatch de tamanho já é "não bate",
  // sem vazar timing (o comprimento de um segredo gerado por nós não é informação sensível).
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

async function logInbound(params: {
  organizationId: string;
  connectionId: string;
  entityType: 'lead' | 'deal';
  leadId: string | null;
  bitrixRecordId: string;
  status: 'success' | 'skipped' | 'failed';
  errorMessage?: string;
}): Promise<void> {
  await prisma.bitrixSyncLog
    .create({
      data: {
        organizationId: params.organizationId,
        connectionId: params.connectionId,
        direction: 'inbound',
        entityType: params.entityType,
        leadId: params.leadId,
        bitrixRecordId: params.bitrixRecordId,
        status: params.status,
        errorMessage: params.errorMessage ?? null,
      },
    })
    .catch((err) =>
      logger.error(
        { err, ...params },
        '[bitrix] Falha ao gravar BitrixSyncLog do webhook de entrada',
      ),
    );
}

// Serialização por entidade (tenant+tipo+registro) dentro do processo: o worker roda com
// concorrência 5 e o fallback sem fila dispara em background sem limite — dois eventos do
// mesmo lead em paralelo faziam read-modify-write de `qualification` um sobre o outro
// (lost update) e podiam gravar fora de ordem. A cadeia por chave garante um por vez por
// entidade sem bloquear entidades distintas. (Entre réplicas, a fila + jobId por fingerprint
// continua sendo a dedupe; esta trava cobre o processo e o fallback.)
const entityChains = new Map<string, Promise<void>>();

export function processEvent(
  organizationId: string,
  connectionId: string,
  webhookUrl: string,
  eventType: string,
  bitrixRecordId: string,
  deliveryFingerprint: string,
): Promise<void> {
  const spec = SUPPORTED_EVENTS[eventType];
  if (!spec) return Promise.resolve();
  const key = `${organizationId}:${spec.entity}:${bitrixRecordId}`;
  const previous = entityChains.get(key) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(() =>
      processEventSerialized(
        organizationId,
        connectionId,
        webhookUrl,
        eventType,
        bitrixRecordId,
        deliveryFingerprint,
      ),
    );
  entityChains.set(key, run);
  void run
    .catch(() => undefined)
    .finally(() => {
      if (entityChains.get(key) === run) entityChains.delete(key);
    });
  return run;
}

async function processEventSerialized(
  organizationId: string,
  connectionId: string,
  webhookUrl: string,
  eventType: string,
  bitrixRecordId: string,
  deliveryFingerprint: string,
): Promise<void> {
  const spec = SUPPORTED_EVENTS[eventType];
  if (!spec) return;

  await requestContext.run({ tenantId: organizationId }, async () => {
    const lead = await prisma.lead.findFirst({
      where: { organizationId, [spec.idField]: bitrixRecordId },
      include: { contact: { select: { role: true } } },
    });
    if (!lead) {
      // Registro ainda não importado — ver comentário de topo do arquivo sobre por que este
      // webhook nunca cria, só atualiza. Não é um erro: a pessoa pode nem querer este
      // registro no Atlas.
      await logInbound({
        organizationId,
        connectionId,
        entityType: spec.entity,
        leadId: null,
        bitrixRecordId,
        status: 'skipped',
      });
      return;
    }

    if (spec.action === 'delete') {
      await prisma.lead.updateMany({
        where: { id: lead.id, organizationId },
        data: {
          [spec.idField]: null,
          bitrixSyncStatus: 'failed',
          bitrixSyncError: 'Registro excluído no Bitrix24 — vínculo removido.',
        },
      });
      await logInbound({
        organizationId,
        connectionId,
        entityType: spec.entity,
        leadId: lead.id,
        bitrixRecordId,
        status: 'success',
        errorMessage: 'Registro excluído no Bitrix24 — vínculo local removido.',
      });
      return;
    }

    try {
      const method = spec.entity === 'lead' ? 'crm.lead.get' : 'crm.deal.get';
      const { result: raw } = await callBitrix<{ result: Record<string, unknown> }>(
        webhookUrl,
        method,
        { id: bitrixRecordId },
      );
      const enumMaps = await resolveEnumMaps(webhookUrl, spec.entity);
      const {
        qualification,
        leadFields: rawLeadFields,
        contactFields,
      } = applyInboundCustomFields(raw, spec.entity, enumMaps);
      const leadFields = rawLeadFields;

      const statusIdKey = spec.entity === 'lead' ? 'STATUS_ID' : 'STAGE_ID';
      const stageId = raw[statusIdKey] as string | undefined;

      // Supressão de eco: nosso próprio push outbound dispara ONCRM*UPDATE no Bitrix, que
      // volta por este webhook. Se nada mudou de fato em relação ao registro local, não
      // reescreve (inflaria updatedAt e adiaria reclaim de sync órfão) nem republica no
      // domainEventMesh (workflows/agentes reagiriam a um "evento" que fomos nós que
      // causamos, podendo empurrar de volta — loop de eco pela camada de automação).
      const currentQualification = (lead.qualification as Record<string, unknown> | null) ?? {};
      const qualificationChanged = Object.entries(qualification).some(
        ([key, value]) => JSON.stringify(currentQualification[key]) !== JSON.stringify(value),
      );
      const leadFieldsChanged = Object.entries(leadFields).some(
        ([key, value]) =>
          JSON.stringify((lead as Record<string, unknown>)[key]) !== JSON.stringify(value),
      );
      const stageChanged = stageId !== undefined && stageId !== lead.bitrixStageLabel;
      // contactRole presente NÃO é mudança por si: o campo UF de papel vem preenchido em
      // praticamente todo registro, então tratar presença como mudança anulava a supressão
      // de eco acima — todo eco do nosso push reescrevia o lead (inflando updatedAt e
      // adiando o reclaim de sync órfão) e republicava no mesh. Só conta se o papel
      // difere do já gravado no contato (sem contato vinculado, nada a gravar).
      const contactRoleChanged =
        contactRole !== null && lead.contactId !== null && contactRole !== lead.contact?.role;
      if (!stageChanged && !qualificationChanged && !leadFieldsChanged && !contactRoleChanged) {
        await logInbound({
          organizationId,
          connectionId,
          entityType: spec.entity,
          leadId: lead.id,
          bitrixRecordId,
          status: 'skipped',
        });
        return;
      }

      // Escrita escopada por tenant (defesa em profundidade além da RLS do requestContext):
      // updateMany com organizationId nunca toca lead de outra organização, mesmo se o
      // findFirst acima um dia perder o filtro.
      const updated = await prisma.lead.updateMany({
        where: { id: lead.id, organizationId },
        data: {
          ...(stageId ? { bitrixStageLabel: stageId } : {}),
          ...(Object.keys(qualification).length > 0
            ? {
                qualification: {
                  ...(lead.qualification as Record<string, unknown> | null),
                  ...qualification,
                },
              }
            : {}),
          ...leadFields,
        } as Prisma.LeadUpdateInput,
      });
      if (updated.count === 0) {
        throw new Error(
          `Lead ${lead.id} não atualizado: fora do tenant ${organizationId} ou removido durante o processamento`,
        );
      }

      if (contactRoleChanged && contactRole && lead.contactId) {
        await prisma.contact
          .updateMany({
            where: { id: lead.contactId, organizationId },
            data: { role: contactRole },
          })
      if (Object.keys(contactFields).length > 0 && lead.contactId) {
          .update({ where: { id: lead.contactId }, data: contactFields })
          .catch(() => {
            /* contato pode ter sido removido — não bloqueia o resto */
          });
      }

      await logInbound({
        organizationId,
        connectionId,
        entityType: spec.entity,
        leadId: lead.id,
        bitrixRecordId,
        status: 'success',
      });

      // Onda 05 - Opção 3: Publicação em tempo real no domainEventMesh para disparar agentes e workflows
      // O webhook de saída do Bitrix não traz id de evento — a identidade estável da entrega é o
      // fingerprint do corpo autenticado (o mesmo que o replay guard usa). Prefixos distintos por
      // evento do mesh: o UNIQUE da outbox é (organizationId, idempotencyKey) e os dois publishes
      // desta mesma entrega não podem colidir entre si.
      await domainEventMesh
        .publish<BitrixWebhookEventPayload>(
          {
            eventType: 'BITRIX_WEBHOOK_RECEIVED',
            eventVersion: '1.0.0',
            organizationId,
            correlationId: `bitrix-inbound-${bitrixRecordId}-${Date.now()}`,
            producer: 'bitrix-webhook-service',
            aggregateId: lead.id,
            payload: {
              connectionId,
              eventType,
              entityType: spec.entity,
              bitrixRecordId,
              leadId: lead.id,
              stageId,
              qualification,
              leadFields,
            },
          },
          { idempotencyKey: `bitrix-webhook:${deliveryFingerprint}` },
        )
        .catch((meshErr) => {
          logger.warn(
            { meshErr, leadId: lead.id },
            '[bitrix] Falha ao publicar BITRIX_WEBHOOK_RECEIVED no domainEventMesh',
          );
        });

      await domainEventMesh
        .publish(
          {
            eventType: 'ENGAGEMENT_SIGNAL_RECEIVED',
            eventVersion: '1.0.0',
            organizationId,
            correlationId: `bitrix-sync-${bitrixRecordId}-${Date.now()}`,
            producer: 'bitrix-webhook-service',
            aggregateId: lead.id,
            payload: {
              integration: 'bitrix24',
              eventType,
              entityType: spec.entity,
              bitrixRecordId,
              leadId: lead.id,
              stageId,
            },
          },
          { idempotencyKey: `bitrix-engagement:${deliveryFingerprint}` },
        )
        .catch((meshErr) => {
          logger.warn(
            { meshErr, leadId: lead.id },
            '[bitrix] Falha ao publicar evento no domainEventMesh',
          );
        });

      logger.info(
        { organizationId, connectionId, leadId: lead.id, bitrixRecordId, eventType },
        '[bitrix] Lead atualizado via webhook de entrada',
      );
    } catch (err: any) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      // Sinal agregado/acionável por alerta (bloqueador #11 de /AGENTS.md) — antes desta
      // correção, uma falha do webhook de ENTRADA só existia em BitrixSyncLog (visível na
      // tela de Integrações desta organização) e no log de aplicação, mas nunca somava na
      // série Prometheus que a regra `BitrixSyncFailuresHigh` observa — diferente do
      // push/pull automático (outboundSync.ts/syncRules.ts), que já incrementam esta
      // métrica em toda falha. Um portal que passasse a mandar eventos de entrada
      // quebrados repetidamente nunca disparava alerta, só ficava visível pra quem abrisse
      // a tela manualmente.
      bitrixSyncFailuresTotal.inc({ tenant: organizationId, entity: spec.entity });
      await logInbound({
        organizationId,
        connectionId,
        entityType: spec.entity,
        leadId: lead.id,
        bitrixRecordId,
        status: 'failed',
        errorMessage,
      });
      throw err;
    }
  });
}

async function handleWebhook(req: Request, res: Response): Promise<void> {
  const connectionId = routeParam(req.params.connectionId, 'connectionId');
  const body = req.body as Record<string, unknown>;
  const auth = body?.auth as Record<string, unknown> | undefined;
  const applicationToken =
    typeof auth?.application_token === 'string' ? auth.application_token : null;

  const timestamp =
    req.header('x-bitrix-timestamp') || req.header('x-timestamp') || (body?.ts as string);
  const tsValidation = validateWebhookTimestamp(timestamp);
  if (!tsValidation.valid) {
    logger.warn('Webhook rejeitado por timestamp inválido (Replay Protection)');
    res.status(401).json({ success: false, error: 'Timestamp inválido ou expirado.' });
    return;
  }

  if (!applicationToken) {
    // 401: sem o segredo por conexão a entrega não é autenticável (não é "corpo inválido").
    res.status(401).json({ success: false, error: 'Token inválido.' });
    return;
  }

  // bypassRls só cobre ESTE lookup por id (ver allowlist em src/lib/prisma.ts) — não há tenant
  // conhecido ainda nesta linha, só o connectionId da URL. Toda leitura/escrita seguinte roda
  // dentro de requestContext.run({ tenantId: connection.organizationId }) com RLS normal.
  // Select mínimo pré-autenticação: a webhookUrl (credencial do portal) NÃO é carregada/
  // decifrada antes de o application_token provar quem chama.
  const connection = await requestContext.run({ bypassRls: true }, () =>
    prisma.bitrixConnection.findUnique({
      where: { id: connectionId },
      select: { id: true, organizationId: true, inboundEventsEnabled: true, webhookSecret: true },
    }),
  );

  if (!connection?.inboundEventsEnabled || !connection.webhookSecret) {
    // 404 genérico — não confirma nem nega se o connectionId existe, para não dar pista a
    // quem estiver testando URLs às cegas.
    res.status(404).json({ success: false, error: 'Não encontrado.' });
    return;
  }

  if (!safeEqual(applicationToken, connection.webhookSecret)) {
    logger.warn(
      { connectionId },
      '[bitrix] Webhook de entrada com application_token inválido — descartado',
    );
    res.status(401).json({ success: false, error: 'Token inválido.' });
    return;
  }

  const eventType = typeof body.event === 'string' ? body.event : '';
  const dataFields = (body.data as Record<string, unknown> | undefined)?.FIELDS as
    | Record<string, unknown>
    | undefined;
  const bitrixRecordId = dataFields?.ID != null ? String(dataFields.ID) : null;

  if (!SUPPORTED_EVENTS[eventType] || !bitrixRecordId) {
    // Eventos que não tratamos (ex.: ONCRMCONTACTADD) são aceitos de propósito — devolver erro
    // faria o admin do Bitrix mostrar o webhook como "falhando" por eventos que nunca vamos
    // processar. Mesmo padrão do webhook do SDR de voz (birthVoice.webhook.ts).
    res.status(200).json({ success: true, ignored: eventType || 'sem evento reconhecido' });
    return;
  }

  // Sem assinatura por requisição (application_token é fixo por conexão). Fingerprint inclui o
  // corpo inteiro, não só evento+registro: o Bitrix pode mandar dois eventos reais e distintos
  // (ex.: dois ONCRMLEADUPDATE do mesmo lead, minutos-de-diferença) para o mesmo registro — usar
  // só evento+registro faria o segundo, legítimo, ser descartado como replay do primeiro. O corpo
  // completo (inclui `ts` quando o Bitrix o envia) diferencia entregas reais distintas; só bate
  // quando os bytes são efetivamente os mesmos. Ver webhookReplayGuard.ts.
  const deliveryFingerprint = webhookDeliveryFingerprint(
    connectionId,
    eventType,
    bitrixRecordId,
    JSON.stringify(body),
  );
  const replayCheck = await claimWebhookDelivery('bitrix', deliveryFingerprint);
  if (replayCheck === 'replay') {
    res.status(200).json({ success: true, outcome: 'duplicate-delivery' });
    return;
  }

  const jobData: BitrixWebhookJobData = {
    organizationId: connection.organizationId,
    connectionId: connection.id,
    eventType,
    bitrixRecordId,
    deliveryFingerprint,
  };

  try {
    const enqueued = await enqueueBitrixWebhookEvent(jobData);
    if (enqueued) {
      res.status(200).json({ success: true, queued: true });
      return;
    }

    // Sem fila BullMQ ativa (REDIS_URL/ENABLE_QUEUES desligados): responde 200 imediato e dispara
    // processEvent em background para não bloquear a resposta HTTP do portal Bitrix24.
    res.status(200).json({ success: true, queued: false });
    // Só após autenticar: carrega a credencial do portal, escopada por tenant.
    const credential = await requestContext.run({ tenantId: connection.organizationId }, () =>
      prisma.bitrixConnection.findFirst({
        where: { id: connection.id, organizationId: connection.organizationId },
        select: { webhookUrl: true },
      }),
    );
    if (!credential) {
      logger.error(
        { connectionId },
        '[bitrix] Conexão sumiu entre autenticação e processamento do webhook',
      );
      return;
    }
    void processEvent(
      connection.organizationId,
      connection.id,
      credential.webhookUrl,
      eventType,
      bitrixRecordId,
      deliveryFingerprint,
    ).catch(async (error: any) => {
      // Libera o claim de replay: o processamento falhou sem retry automático neste
      // caminho, então uma reentrega manual do mesmo corpo não pode ser descartada
      // como duplicada.
      await releaseWebhookDelivery('bitrix', deliveryFingerprint);
      logger.error(
        { err: error, connectionId, eventType, bitrixRecordId },
        '[bitrix] Falha ao processar evento do webhook de entrada em background',
      );
    });
  } catch (error: any) {
    // Enqueue falhou e responderemos 500: libera o claim para o retry do Bitrix com o
    // mesmo corpo ser aceito, em vez de descartado como replay (perda do evento).
    await releaseWebhookDelivery('bitrix', deliveryFingerprint);
    logger.error(
      { err: error, connectionId, eventType, bitrixRecordId },
      '[bitrix] Falha ao enfileirar evento do webhook de entrada',
    );
    res.status(500).json({ success: false, error: 'Falha ao processar evento.' });
  }
}

export async function processQueuedWebhookEvent(data: BitrixWebhookJobData): Promise<void> {
  const connection = await requestContext.run({ tenantId: data.organizationId }, () =>
    prisma.bitrixConnection.findUnique({
      where: { id: data.connectionId },
      select: { organizationId: true, inboundEventsEnabled: true, webhookUrl: true },
    }),
  );
  if (
    !connection ||
    connection.organizationId !== data.organizationId ||
    !connection.inboundEventsEnabled
  ) {
    // Job concluído sem efeito de propósito (conexão removida/desabilitada ou payload forjado
    // com tenant divergente) — mas nunca em silêncio: sem este log um evento "processado" pela
    // fila seria indistinguível de um processado de verdade nos dashboards.
    logger.warn(
      {
        organizationId: data.organizationId,
        connectionId: data.connectionId,
        eventType: data.eventType,
        bitrixRecordId: data.bitrixRecordId,
      },
      '[bitrix] Job inbound descartado: conexão inexistente, tenant divergente ou inboundEventsEnabled desligado',
    );
    return;
  }
  await processEvent(
    data.organizationId,
    data.connectionId,
    connection.webhookUrl,
    data.eventType,
    data.bitrixRecordId,
    data.deliveryFingerprint,
  );
}

export function createBitrixWebhookWorker() {
  return buildQueueWorker(processQueuedWebhookEvent);
}

const router = Router();

// express.urlencoded porque o webhook de saída do Bitrix ("исходящий вебхук") envia
// application/x-www-form-urlencoded por padrão, com chaves aninhadas (auth[application_token],
// data[FIELDS][ID]) — extended:true faz o qs expandir isso em objetos aninhados de verdade. Esta
// rota é montada antes do express.json() global em server.ts, mesmo padrão do webhook do SDR de
// voz (birthVoice.webhook.ts) e do 3CX.
router.post(
  '/webhook/:connectionId',
  express.urlencoded({ extended: true, limit: '256kb' }),
  handleWebhook,
);
router.all('/webhook/:connectionId', webhookPostOnly);

export const bitrixWebhookRoutes = router;

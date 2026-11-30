import { logger } from '../../../../lib/logger.js';
import type { DailyPlanItemOrigin } from '../../../../shared/contracts/dailyPlan.contract.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { callBitrix, getConnectionWebhookUrl } from './client.js';
import {
  type DailyPlanActor,
  assertPlanItemOwnership,
  assertValidTimelineEntityType,
  fetchDailyPlanActivityForAuthz,
  fetchDailyPlanLeadForAuthz,
  fetchDailyPlanTaskForAuthz,
  parseDate,
  resolveActivityTimelineEntity,
  resolveDailyPlanItemRef,
  resolvePlanAuthzContext,
  resolvePlanConnection,
  toPlanDate,
  toPlanTime,
} from './dailyPlan.service.js';
import { getBitrixUsers } from './deals.js';

/**
 * Histórico real de comentários do Bitrix24 para um item do Plano Diário — extraído de
 * dailyPlan.service.ts (ver check-hotspots.ts / HOTSPOT_EXCEPTIONS.md) porque é uma preocupação
 * distinta de montar o plano ao vivo: leitura sob demanda de comentários já existentes, não
 * construção do radar de itens.
 *
 * Autorização (mesmo padrão de `completeDailyPlanItem`/`addDailyPlanItemNote`): antes desta
 * correção o endpoint lia comentários de QUALQUER entidade/item por `itemType`/`itemId`/
 * `entityType`/`entityId` livres — IDs do Bitrix são sequenciais, então qualquer autenticado
 * enumerava o histórico de conversa de itens de colegas (handoff
 * `.agents/handoffs/onda-4/06-para-50-dailyplan-complete-note-idor.md`). Agora o item é carregado
 * no portal e a posse é exigida (ADMIN/GESTOR têm override); a entidade da timeline também é
 * resolvida no servidor, não mais vinda do cliente.
 */

/** "DD/MM HH:MM" no fuso do time comercial, para formatar comentários vindos do Bitrix24. */
function formatBitrixCommentDate(value: string | undefined): string {
  const date = parseDate(value);
  if (!date) return '';
  return `${toPlanDate(date)?.split('-').reverse().join('/') ?? ''} ${toPlanTime(date) ?? ''}`.trim();
}

/**
 * Busca os comentários já existentes no Bitrix24 para um item do Plano Diário (histórico real,
 * não só o que a Central adicionou) — chamada sob demanda quando o usuário abre a gaveta de
 * observações de um item, nunca em lote no carregamento do plano (o plano pode trazer 500+ itens;
 * buscar comentário de cada um eagerly seria caro e lento — ver performance/SKILL.md).
 */
export async function fetchDailyPlanItemNotes(
  organizationId: string,
  actor: DailyPlanActor,
  itemType: DailyPlanItemOrigin | string,
  itemId: string,
  entityType?: string,
  entityId?: string,
): Promise<string[]> {
  const { itemType: origin, rawId } = resolveDailyPlanItemRef(itemType, itemId);
  assertValidTimelineEntityType(entityType);
  void entityId; // entidade é resolvida no servidor — o par do cliente não decide o destino

  if (origin === 'LOCAL_ACTIVITY') return [];

  const connection = await resolvePlanConnection(organizationId);
  if (!connection) return [];

  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);
  const authz = await resolvePlanAuthzContext(organizationId, connection.id, actor);

  try {
    if (origin === 'BITRIX_TASK') {
      // Autorização antes de ler: tarefa alheia → 403 (IDOR de leitura de comentários).
      const task = await fetchDailyPlanTaskForAuthz(webhookUrl, rawId);
      assertPlanItemOwnership(
        authz,
        [task.CREATED_BY, task.RESPONSIBLE_ID],
        'Você não tem permissão para ver os comentários desta tarefa.',
      );

      // task.commentitem.getlist não funciona nos portais já migrados para o "novo card de
      // tarefa" (usam im.dialog.messages.get para o chat) — falha silenciosa (array vazio) nesse
      // caso, o mesmo padrão de degradação já usado no resto de dailyPlan.service.ts.
      const payload = await callBitrix<{
        result?: Array<{ AUTHOR_NAME?: string; POST_MESSAGE?: string; POST_DATE?: string }>;
      }>(webhookUrl, 'task.commentitem.getlist', { TASKID: rawId });
      return (payload?.result || [])
        .filter((c) => c.POST_MESSAGE)
        .map(
          (c) =>
            `[${formatBitrixCommentDate(c.POST_DATE)}] ${c.AUTHOR_NAME || 'Bitrix24'}: ${c.POST_MESSAGE}`,
        );
    }

    // BITRIX_ACTIVITY / BITRIX_LEAD — timeline do lead/negócio/contato/empresa vinculado ao item.
    let finalEntityType: string;
    let finalEntityId: string;

    if (origin === 'BITRIX_LEAD') {
      const lead = await fetchDailyPlanLeadForAuthz(webhookUrl, rawId);
      assertPlanItemOwnership(
        authz,
        [lead.ASSIGNED_BY_ID],
        'Você não tem permissão para ver os comentários deste lead.',
      );
      finalEntityType = 'lead';
      finalEntityId = rawId;
    } else {
      const activity = await fetchDailyPlanActivityForAuthz(webhookUrl, rawId);
      assertPlanItemOwnership(
        authz,
        [activity.RESPONSIBLE_ID],
        'Você não tem permissão para ver os comentários desta atividade.',
      );
      const entity = resolveActivityTimelineEntity(activity);
      if (!entity) return []; // sem entidade CRM vinculada não há timeline para ler
      finalEntityType = entity.entityType;
      finalEntityId = entity.entityId;
    }

    const [payload, users] = await Promise.all([
      callBitrix<{
        result?: Array<{ AUTHOR_ID?: string | number; COMMENT?: string; CREATED?: string }>;
      }>(webhookUrl, 'crm.timeline.comment.list', {
        filter: { ENTITY_ID: finalEntityId, ENTITY_TYPE: finalEntityType },
      }),
      getBitrixUsers(organizationId, connection.id),
    ]);
    const userNameById = new Map(users.map((u) => [u.id, u.name]));

    return (payload?.result || [])
      .filter((c) => c.COMMENT)
      .map((c) => {
        const authorName = userNameById.get(String(c.AUTHOR_ID ?? '')) || 'Bitrix24';
        return `[${formatBitrixCommentDate(c.CREATED)}] ${authorName}: ${c.COMMENT}`;
      });
  } catch (err: any) {
    // AppError de authz/404 propaga — não é falha transitória de leitura. Erros do Bitrix
    // (TransientBitrixError/BitrixDefinitiveError) degradam para [] como antes.
    if (err instanceof AppError) throw err;
    logger.warn(
      { err, organizationId, itemType: origin, itemId: rawId },
      '[daily-plan] Falha ao buscar comentários existentes do Bitrix24 para o item',
    );
    return [];
  }
}

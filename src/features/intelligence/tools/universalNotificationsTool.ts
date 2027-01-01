import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { getTenantId } from '../../../lib/context.js';
import { integrationSettingsRepository } from '../../../lib/integrations/integrationSettings.repository.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { buildPushDeepLink } from '../../../mobile/deeplinks/handler.js';
import { assertSafeExternalUrl, safeFetch } from '../../../shared/security/urlGuard.js';
import { notificationService } from '../../notifications/notification.service.js';
import { pushDeviceService } from '../../notifications/push/pushDevice.service.js';
import { planPushDispatch } from '../../notifications/push/pushDispatch.js';
import { recordDispatchPlan } from '../../notifications/push/pushDispatchLog.service.js';
import {
  executePushDispatch,
  isPushProviderConfigured,
  type PushDispatchExecution,
} from '../../notifications/push/pushSender.service.js';
import { sseService } from '../../notifications/sse.service.js';
import { reconfigurationPayload } from './integrationConfigState.js';

/**
 * Dispatcher Universal de Notificações Multi-Dispositivo:
 * - Pop-up / Toast em tempo real na plataforma (In-App Notification + SSE stream)
 * - Push individual (com userId): sender FCM real via plano/idempotência
 *   (OP-005) quando a credencial está no ambiente; sem credencial, estado
 *   `provider_not_configured`, sem fingir fila. Alerta endereçado a um usuário
 *   nunca vai para o tópico/webhook da organização.
 * - Webhook de push da organização (broadcast, gateway externo da org) — NÃO é
 *   FCM/APNS nem entrega a dispositivo específico.
 * - Resumo compacto para relógio via o mesmo webhook (sem canal wearable próprio)
 * - SMS: apenas informa se o gateway está configurado; este dispatcher não envia SMS
 *
 * Verdade de estado (FIX-PUSH-MOBILE-20261215): nenhum canal afirma entrega que não
 * aconteceu. `delivered` só é true no in-app criado; gateway aceito é
 * `deliveryState: 'gateway_accepted'`, não entrega no aparelho.
 */
export const universalNotificationsTool = new DynamicStructuredTool({
  name: 'universal_notifications_dispatcher',
  description:
    'Dispara alertas: Pop-up/Toast na tela do sistema e, para broadcast da organização, webhook de push configurado pela org (não é FCM/APNS nem entrega a um usuário específico). Informa o estado real de cada canal, sem afirmar entrega não ocorrida.',
  schema: z.object({
    channels: z
      .array(z.enum(['in_app_popup', 'mobile_push', 'smartwatch_wrist', 'sms_alert']))
      .min(1)
      .default(['in_app_popup', 'mobile_push', 'smartwatch_wrist'])
      .describe('Canais e dispositivos onde a notificação deve ser entregue.'),
    title: z.string().min(2).max(120).describe('Título do alerta.'),
    message: z.string().min(2).max(1000).describe('Mensagem completa da notificação.'),
    wristSummary: z
      .string()
      .max(65)
      .optional()
      .describe(
        'Texto ultra-curto (até 65 caracteres) otimizado para leitura rápida na tela do relógio (Smartwatch).',
      ),
    kind: z
      .enum(['Info', 'Success', 'Warning', 'Alert'])
      .default('Info')
      .describe('Severidade visual da notificação.'),
    userId: z
      .string()
      .optional()
      .describe('ID do usuário destinatário (vazio envia para toda a equipe da organização).'),
    leadId: z.string().optional().describe('ID do lead associado ao alerta (opcional).'),
  }),
  func: async ({ channels, title, message, wristSummary, kind, userId, leadId }) => {
    try {
      const organizationId = getTenantId();
      if (!organizationId) {
        return JSON.stringify({ error: 'Contexto de organização (tenant) ausente.' });
      }

      // Alvo precisa pertencer ao tenant: userId/leadId de outra organização são
      // rejeitados antes de criar notificação, SSE ou webhook (sem vazar existência).
      if (userId) {
        const targetUser = await prisma.user.findFirst({
          where: { id: userId, organizationId },
          select: { id: true },
        });
        if (!targetUser) {
          return JSON.stringify({ error: 'Usuário destinatário não pertence à organização.' });
        }
      }
      if (leadId) {
        const targetLead = await prisma.lead.findFirst({
          where: { id: leadId, organizationId },
          select: { id: true },
        });
        if (!targetLead) {
          return JSON.stringify({ error: 'Lead associado não pertence à organização.' });
        }
      }

      const deliveries: Record<string, unknown> = {};
      let createdNotificationId: string | null = null;

      const kindMap = {
        Info: 'Info' as const,
        Success: 'Sucesso' as const,
        Warning: 'Alerta' as const,
        Alert: 'Alerta' as const,
      };
      const notificationKind = kindMap[kind] ?? 'Info';

      // 1. In-App Pop-up / Sino + Stream SSE em tempo real
      if (channels.includes('in_app_popup')) {
        const created = await notificationService.create({
          organizationId,
          title,
          body: message,
          kind: notificationKind,
          entity: leadId ? 'lead' : 'swarm',
          entityId: leadId ?? null,
          userId: userId ?? null,
        });

        if (leadId) {
          sseService.notifyVoiceQualified(organizationId, leadId, `${title}: ${message}`);
        }

        createdNotificationId = created?.id ?? null;
        deliveries.in_app_popup = {
          delivered: Boolean(created?.id),
          deliveryState: created?.id ? 'created' : 'failed',
          notificationId: created?.id ?? null,
          realtimePopupSseTriggered: Boolean(leadId),
        };
      }

      // 2. Push individual (userId) via sender FCM OP-005, ou webhook da
      // organização + resumo de relógio no broadcast. Com userId, o alerta é
      // individual e NÃO pode ir para o tópico/webhook da org (vazaria
      // título/mensagem para todos os assinantes).
      if (channels.includes('mobile_push') || channels.includes('smartwatch_wrist')) {
        const compactGlance = (wristSummary || `${title}: ${message}`).slice(0, 65);
        const targeted = Boolean(userId);
        let deliveryState: string;
        let gatewayDispatched = false;
        let reconfiguration: unknown;
        let registeredDeviceCount: number | null = null;
        let dispatchPlan: {
          state: string;
          dedupKey: string;
          deepLink: string;
          ttlSeconds: number;
          logId?: string;
          duplicate?: boolean;
          badge?: number;
        } | null = null;
        let pushExecution: PushDispatchExecution | null = null;

        if (targeted && userId) {
          // Push individual (OP-005): plano (opt-out/quiet hours/lock screen) +
          // log idempotente + sender FCM real quando configurado. Sem credencial
          // o plano nasce provider_not_configured e nada sai — sem fingir fila.
          deliveryState = 'not_dispatched_provider_not_configured';
          try {
            const devices = await pushDeviceService.listOwn(organizationId, userId);
            const unreadCount = await notificationService
              .unreadCount(organizationId, userId)
              .catch(() => undefined);
            const plan = planPushDispatch({
              organizationId,
              userId,
              notificationId: createdNotificationId,
              title,
              body: message,
              entity: leadId ? 'lead' : null,
              entityId: leadId ?? null,
              priority: kind === 'Alert' ? 'high' : 'normal',
              kind,
              unreadCount,
              devices,
              providerConfigured: isPushProviderConfigured(),
            });
            registeredDeviceCount = plan.deviceCount;
            dispatchPlan = {
              state: plan.state,
              dedupKey: plan.dedupKey,
              deepLink: plan.payload.data.deepLink,
              ttlSeconds: plan.ttlSeconds,
              badge: plan.payload.badge,
            };
            // Idempotência persistida ANTES do envio: mesmo alerta de novo =
            // duplicate e não reenvia. Falha do log = idempotência não provada,
            // então NÃO envia (fail-closed), sem fingir entrega.
            let recorded: { id: string; duplicate: boolean } | null = null;
            try {
              recorded = await recordDispatchPlan({
                organizationId,
                userId,
                notificationId: createdNotificationId,
                plan,
              });
              dispatchPlan.logId = recorded.id;
              dispatchPlan.duplicate = recorded.duplicate;
            } catch {
              dispatchPlan.duplicate = false;
            }
            if (plan.state === 'ready_to_dispatch' && recorded && !recorded.duplicate) {
              pushExecution = await executePushDispatch({
                organizationId,
                userId,
                plan,
                priority: kind === 'Alert' ? 'high' : 'normal',
                duplicate: false,
              });
            }
            deliveryState =
              plan.state === 'no_registered_devices'
                ? 'not_dispatched_no_registered_devices'
                : plan.state === 'muted_by_category'
                  ? 'not_dispatched_muted_by_category'
                  : plan.state === 'deferred_quiet_hours'
                    ? 'not_dispatched_deferred_quiet_hours'
                    : plan.state === 'provider_not_configured'
                      ? 'not_dispatched_provider_not_configured'
                      : recorded?.duplicate
                        ? 'duplicate_not_dispatched'
                        : !recorded
                          ? 'not_dispatched_dispatch_log_unavailable'
                          : pushExecution?.delivered
                            ? 'delivered_to_provider'
                            : pushExecution &&
                                pushExecution.unsupportedCount > 0 &&
                                pushExecution.failedCount === 0
                              ? 'not_dispatched_unsupported_platform'
                              : 'not_delivered_provider_error';
          } catch {
            registeredDeviceCount = null;
            deliveryState = 'not_dispatched_dispatch_unavailable';
          }
        } else {
          // URL do gateway (secret no catálogo — tópico ntfy é capability URL) decifrada
          // só para o fetch; nunca entra em `deliveries` (que volta para o LLM).
          const push = await integrationSettingsRepository.lookup(organizationId, 'push_wearables');
          const pushWebhookUrl =
            push.state === 'configured' ? (push.values.webhookUrl?.trim() ?? '') : '';
          const pushApiKey = push.state === 'configured' ? (push.values.apiKey?.trim() ?? '') : '';

          if (push.state === 'unreadable') {
            deliveryState = 'not_dispatched_gateway_unreadable';
            reconfiguration = reconfigurationPayload('push_wearables', push.message);
          } else if (!pushWebhookUrl) {
            deliveryState = 'not_dispatched_gateway_not_configured';
          } else {
            const wearablePayload = {
              title,
              body: message,
              smartwatchGlanceText: compactGlance,
              hapticPattern:
                kind === 'Alert' || kind === 'Warning' ? 'urgent-double-pulse' : 'gentle-tap',
              notificationId: createdNotificationId,
              entity: leadId ? 'lead' : 'swarm',
              entityId: leadId ?? null,
              deepLink: buildPushDeepLink(leadId ? 'lead' : null, leadId ?? null),
              priority: kind === 'Alert' ? 'high' : 'normal',
            };
            try {
              // safeFetch valida e fixa a conexão nos endereços já resolvidos (sem DNS
              // rebinding nem redirect para host interno — ver urlGuard.ts).
              await assertSafeExternalUrl(pushWebhookUrl);
              const res = await safeFetch(pushWebhookUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(pushApiKey
                    ? {
                        Authorization: pushApiKey.toLowerCase().startsWith('bearer ')
                          ? pushApiKey
                          : `Bearer ${pushApiKey}`,
                      }
                    : {}),
                },
                body: JSON.stringify(wearablePayload),
                signal: AbortSignal.timeout(8000),
              });
              gatewayDispatched = res.ok;
              deliveryState = res.ok ? 'gateway_accepted' : 'gateway_rejected';
            } catch (err) {
              deliveryState = 'gateway_unreachable';
              logger.warn(
                { err },
                'Push gateway externo indisponível; notificação mantida apenas no app.',
              );
            }
          }
        }

        if (channels.includes('mobile_push')) {
          deliveries.mobile_push = {
            // delivered só com recibo do provedor FCM (push individual OP-005).
            delivered: pushExecution?.delivered ?? false,
            deliveryState,
            queuedForMobileApp: false,
            remotePushGatewayDispatched: gatewayDispatched,
            ...(registeredDeviceCount !== null ? { registeredDeviceCount } : {}),
            ...(dispatchPlan ? { dispatchPlan } : {}),
            ...(pushExecution
              ? {
                  pushExecution: {
                    deliveredCount: pushExecution.deliveredCount,
                    failedCount: pushExecution.failedCount,
                    prunedCount: pushExecution.prunedCount,
                    unsupportedCount: pushExecution.unsupportedCount,
                    skippedCount: pushExecution.skippedCount,
                  },
                }
              : {}),
            priority: kind === 'Alert' ? 'high' : 'normal',
            ...(reconfiguration ? { remotePushGateway: reconfiguration } : {}),
          };
        }

        if (channels.includes('smartwatch_wrist')) {
          deliveries.smartwatch_wrist = {
            delivered: false,
            // Relógio não herda o estado do push individual: sem canal wearable
            // próprio, alvo individual não tem entrega de relógio.
            deliveryState: targeted ? 'not_dispatched_no_wearable_channel' : deliveryState,
            queuedForWearable: false,
            glanceText: compactGlance,
            hapticPattern:
              kind === 'Alert' || kind === 'Warning' ? 'urgent-double-pulse' : 'gentle-tap',
          };
        }
      }

      // 3. Alerta SMS se solicitado
      if (channels.includes('sms_alert')) {
        // Estado por campo (`fields`), nunca `masked`: a máscara de ilegível é string não vazia.
        const smsStatus = await integrationSettingsRepository.getStatus(organizationId, 'sms');
        deliveries.sms_alert = {
          delivered: false,
          deliveryState: 'not_sent_by_this_dispatcher',
          gatewayConfigured: smsStatus.configured && smsStatus.fields.webhookUrl === 'set',
          ...(smsStatus.unreadable
            ? {
                gatewayUnreadable: true,
                acao: 'Credenciais de SMS ilegíveis — reconfigure a integração no Hub Universal.',
              }
            : {}),
          textPreview: `[BirthHub 360] ${title}: ${message}`.slice(0, 160),
        };
      }

      const channelSucceeded = (channel: string): boolean => {
        const delivery = deliveries[channel] as
          | { delivered?: boolean; deliveryState?: string }
          | undefined;
        if (!delivery) return false;
        return delivery.delivered === true || delivery.deliveryState === 'gateway_accepted';
      };
      const success = channels.every(channelSucceeded);

      return JSON.stringify(
        {
          success,
          partial: !success,
          title,
          channelsDispatched: channels.filter(channelSucceeded),
          channelsRequested: channels,
          deliveries,
        },
        null,
        2,
      );
    } catch (error) {
      logger.error({ error, channels, title }, 'Erro em universalNotificationsTool');
      return JSON.stringify({
        error: 'Falha ao disparar notificações multi-dispositivo.',
        details: error instanceof Error ? error.message : String(error),
      });
    }
  },
});

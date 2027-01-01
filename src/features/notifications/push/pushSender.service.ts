import { FcmSender, type FcmSendResult, loadFcmConfigFromEnv } from './fcmSender.js';
import { pushDeviceService, type ResolvedPushTarget } from './pushDevice.service.js';
import type { PushDispatchPlan } from './pushDispatch.js';

/**
 * Execução do plano de despacho push (OP-005, integração Paco 68).
 *
 * Liga as três peças já entregues: plano puro da Pia 84 (`planPushDispatch`,
 * com opt-out/quiet hours/lock screen/dedup), log idempotente
 * (`recordDispatchPlan`) e sender real FCM (`FcmSender`). Regras:
 * - Só executa plano `ready_to_dispatch` e NÃO duplicado: quem chama registra
 *   o plano antes e passa `duplicate`; duplicado nunca reenvia.
 * - Token resolvido no servidor, escopado ao dono; nunca sai no resultado.
 * - `delivered` só com recibo do provedor (messageId do FCM).
 * - Token morto (`invalid_token`/UNREGISTERED) é podado do registro.
 * - iOS/web ainda sem sender (APNS é da Ceci 83): estado explícito
 *   `unsupported_platform`, nunca entrega fingida.
 * - Sem credencial FCM no ambiente, o sender devolve
 *   `provider_not_configured` por aparelho — sem chamada de rede.
 */

export interface PushSenderDeps {
  sender: { send(input: Parameters<FcmSender['send']>[0]): Promise<FcmSendResult> };
  resolveTokens(
    organizationId: string,
    userId: string,
    deviceIds: string[],
  ): Promise<ResolvedPushTarget[]>;
  pruneDevice(organizationId: string, userId: string, deviceId: string): Promise<boolean>;
}

export type PushTargetOutcome =
  | 'delivered'
  | 'invalid_token_pruned'
  | 'retryable_error'
  | 'fatal_error'
  | 'provider_not_configured'
  | 'unsupported_platform'
  | 'skipped_no_token';

export interface PushDispatchExecution {
  /** true só se ao menos um aparelho teve recibo do provedor. */
  delivered: boolean;
  state: 'executed' | 'duplicate_not_dispatched' | 'not_dispatched';
  planState: PushDispatchPlan['state'];
  deliveredCount: number;
  failedCount: number;
  prunedCount: number;
  unsupportedCount: number;
  skippedCount: number;
  targets: Array<{
    deviceId: string;
    platform: string;
    outcome: PushTargetOutcome;
    messageId?: string;
    providerCode?: string;
  }>;
}

/** Para o chamador montar o plano com `providerConfigured` verdadeiro (Android/FCM). */
export function isPushProviderConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return loadFcmConfigFromEnv(env) !== null;
}

function defaultDeps(): PushSenderDeps {
  return {
    sender: FcmSender.fromEnv(),
    resolveTokens: (organizationId, userId, deviceIds) =>
      pushDeviceService.resolveTokensForDispatch(organizationId, userId, deviceIds),
    pruneDevice: (organizationId, userId, deviceId) =>
      pushDeviceService.pruneDevice(organizationId, userId, deviceId),
  };
}

export async function executePushDispatch(
  input: {
    organizationId: string;
    userId: string;
    plan: PushDispatchPlan;
    priority?: 'normal' | 'high';
    /** Resultado de recordDispatchPlan: true = mesmo alerta já registrado, não reenvia. */
    duplicate?: boolean;
  },
  deps: PushSenderDeps = defaultDeps(),
): Promise<PushDispatchExecution> {
  const base: PushDispatchExecution = {
    delivered: false,
    state: 'not_dispatched',
    planState: input.plan.state,
    deliveredCount: 0,
    failedCount: 0,
    prunedCount: 0,
    unsupportedCount: 0,
    skippedCount: 0,
    targets: [],
  };
  if (input.duplicate) {
    return { ...base, state: 'duplicate_not_dispatched' };
  }
  if (input.plan.state !== 'ready_to_dispatch') {
    return base;
  }

  const { plan } = input;
  const resolved = await deps.resolveTokens(
    input.organizationId,
    input.userId,
    plan.targets.map((target) => target.deviceId),
  );
  const byDeviceId = new Map(resolved.map((target) => [target.deviceId, target]));
  const execution: PushDispatchExecution = { ...base, state: 'executed', targets: [] };

  for (const target of plan.targets) {
    const resolvedTarget = byDeviceId.get(target.deviceId);
    if (!resolvedTarget) {
      execution.skippedCount += 1;
      execution.targets.push({ ...target, outcome: 'skipped_no_token' });
      continue;
    }
    if (resolvedTarget.platform !== 'android') {
      execution.unsupportedCount += 1;
      execution.targets.push({ ...target, outcome: 'unsupported_platform' });
      continue;
    }
    const result = await deps.sender.send({
      deviceToken: resolvedTarget.token,
      title: plan.payload.title,
      body: plan.payload.body,
      data: {
        notificationId: plan.payload.data.notificationId ?? '',
        deepLink: plan.payload.data.deepLink,
        entity: plan.payload.data.entity ?? '',
        entityId: plan.payload.data.entityId ?? '',
        ...(plan.payload.badge !== undefined ? { badge: String(plan.payload.badge) } : {}),
      },
      collapseKey: plan.collapseKey,
      ttlSeconds: plan.ttlSeconds,
      priority: input.priority ?? 'normal',
    });
    if (result.delivered) {
      execution.deliveredCount += 1;
      execution.targets.push({ ...target, outcome: 'delivered', messageId: result.messageId });
    } else if (result.state === 'invalid_token') {
      await deps.pruneDevice(input.organizationId, input.userId, target.deviceId);
      execution.prunedCount += 1;
      execution.targets.push({
        ...target,
        outcome: 'invalid_token_pruned',
        providerCode: result.providerCode,
      });
    } else {
      execution.failedCount += 1;
      execution.targets.push({
        ...target,
        outcome: result.state,
        providerCode: result.providerCode,
      });
    }
  }
  execution.delivered = execution.deliveredCount > 0;
  return execution;
}

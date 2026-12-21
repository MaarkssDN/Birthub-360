import { createHash } from 'node:crypto';
import { buildPushDeepLink } from '../../../mobile/deeplinks/handler.js';
import type { PushDeviceSummary } from './pushDevice.service.js';

/**
 * Plano de despacho de push individual (FIX-PUSH-2-20261215, Agente 84 — Pia).
 *
 * Módulo puro, sem provedor: decide SE um push poderia sair e com qual payload,
 * sem nunca afirmar entrega. O sender FCM/APNS (credencial externa) consome este
 * plano depois; enquanto `providerConfigured` for false, o estado é
 * `provider_not_configured` mesmo com dispositivos registrados.
 *
 * Privacidade: payload de lock screen leva título e corpo genérico por padrão —
 * conteúdo de lead/cliente não vai para a tela bloqueada. O detalhe fica atrás
 * do deep link, após autenticação e checagem de tenant no backend.
 */

export type PushDispatchState =
  | 'no_registered_devices'
  | 'provider_not_configured'
  | 'ready_to_dispatch';

export interface PushDispatchInput {
  organizationId: string;
  userId: string;
  notificationId: string | null;
  title: string;
  body: string;
  entity?: string | null;
  entityId?: string | null;
  priority?: 'normal' | 'high';
  devices: PushDeviceSummary[];
  providerConfigured: boolean;
  /** Só true com consentimento explícito do usuário para conteúdo na lock screen. */
  showBodyOnLockScreen?: boolean;
  ttlSeconds?: number;
}

export interface PushDispatchPlan {
  state: PushDispatchState;
  /** Nunca true aqui: plano não é entrega. Quem entrega é o sender, com recibo. */
  delivered: false;
  deviceCount: number;
  targets: Array<{ deviceId: string; platform: string }>;
  dedupKey: string;
  collapseKey: string;
  ttlSeconds: number;
  payload: {
    title: string;
    body: string;
    data: {
      notificationId: string | null;
      deepLink: string;
      entity: string | null;
      entityId: string | null;
    };
  };
}

const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const MAX_TTL_SECONDS = 7 * 24 * 60 * 60;
const GENERIC_LOCK_SCREEN_BODY = 'Você tem uma nova notificação no BirthHub 360.';

export function planPushDispatch(input: PushDispatchInput): PushDispatchPlan {
  // Opt-out por dispositivo: aparelho desabilitado nunca é alvo.
  const devices = input.devices.filter((device) => device.enabled !== false);
  const deepLink = buildPushDeepLink(input.entity ?? null, input.entityId ?? null);
  const dedupKey = createHash('sha256')
    .update(
      [input.organizationId, input.userId, input.notificationId ?? '', deepLink, input.title].join(
        ':',
      ),
    )
    .digest('hex');
  const ttlSeconds = Math.min(
    Math.max(Math.trunc(input.ttlSeconds ?? DEFAULT_TTL_SECONDS), 0),
    MAX_TTL_SECONDS,
  );

  const state: PushDispatchState =
    devices.length === 0
      ? 'no_registered_devices'
      : input.providerConfigured
        ? 'ready_to_dispatch'
        : 'provider_not_configured';

  return {
    state,
    delivered: false,
    deviceCount: devices.length,
    // Alvos sem token: o sender resolve o token cifrado por deviceId no servidor.
    targets: devices.map((device) => ({
      deviceId: device.id,
      platform: device.platform,
    })),
    dedupKey,
    collapseKey: input.notificationId ?? dedupKey.slice(0, 32),
    ttlSeconds,
    payload: {
      title: input.title.slice(0, 120),
      // Corpo só aparece se TODOS os alvos consentiram (um payload, vários aparelhos).
      body:
        (input.showBodyOnLockScreen ??
        (devices.length > 0 && devices.every((device) => device.showBodyOnLockScreen)))
          ? input.body.slice(0, 240)
          : GENERIC_LOCK_SCREEN_BODY,
      data: {
        notificationId: input.notificationId,
        deepLink,
        entity: input.entity ?? null,
        entityId: input.entityId ?? null,
      },
    },
  };
}

/**
 * Classificação de erro do provedor para o sender futuro:
 * - `prune`: token morto (app desinstalado/token rotacionado) — apagar o registro.
 * - `retry`: falha transitória — retry com backoff, respeitando o TTL do plano.
 * - `fatal`: erro de configuração/payload — não adianta repetir nem podar.
 */
export type PushProviderErrorAction = 'prune' | 'retry' | 'fatal';

const PRUNE_CODES: ReadonlySet<string> = new Set([
  'UNREGISTERED',
  'NotRegistered',
  'InvalidRegistration',
  'registration-token-not-registered',
  'BadDeviceToken',
  'Unregistered',
  '410',
]);

const RETRY_CODES: ReadonlySet<string> = new Set([
  'UNAVAILABLE',
  'INTERNAL',
  'QuotaExceeded',
  'RESOURCE_EXHAUSTED',
  'TooManyRequests',
  '429',
  '500',
  '502',
  '503',
  '504',
]);

export function classifyPushProviderError(code: string): PushProviderErrorAction {
  if (PRUNE_CODES.has(code)) return 'prune';
  if (RETRY_CODES.has(code)) return 'retry';
  return 'fatal';
}

import { createHash } from 'node:crypto';
import {
  buildMobileDeepLinkUrl,
  buildPushDeepLinkPayload,
  toPushData,
  type PushDeepLinkKind,
  type PushDeepLinkPayload,
} from '../push-deeplink/pushDeepLinkPayload.js';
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
 *
 * Data do push (integração 84 Pia sobre o payload do 68 Paco, #1573): o
 * `data` carrega SÓ `{ kind, recordId, tenantId }` via `toPushData` — sem
 * deepLink legado, sem entity/entityId, sem notificationId, sem badge.
 * Entidade sem aba mobile (contact/company), kind desconhecido ou id não
 * opaco (ex.: fallback phoneE164 da inbox) NÃO gera data de detalhe: o push
 * sai genérico (`data: {}`) em vez de vazar PII ou chutar destino. O
 * `deepLink` derivado fica só no plano (log/resumo interno), nunca no data.
 */

export type PushDispatchState =
  | 'no_registered_devices'
  | 'deferred_quiet_hours'
  | 'muted_by_category'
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
  kind?: string;
  /** Não lidas do destinatário (badge do ícone); ausente = sem badge. */
  unreadCount?: number;
  devices: PushDeviceSummary[];
  providerConfigured: boolean;
  /** Só true com consentimento explícito do usuário para conteúdo na lock screen. */
  showBodyOnLockScreen?: boolean;
  ttlSeconds?: number;
  /** Horário de silêncio do usuário (hora local dele); prioridade high fura. */
  quietHours?: { startHour: number; endHour: number; utcOffsetMinutes: number } | null;
  now?: Date;
}

export function isWithinQuietHours(
  quietHours: NonNullable<PushDispatchInput['quietHours']>,
  now: Date,
): boolean {
  const { startHour, endHour, utcOffsetMinutes } = quietHours;
  if (startHour === endHour) return false;
  const localHour = (now.getUTCHours() + Math.trunc(utcOffsetMinutes / 60) + 24) % 24;
  return startHour < endHour
    ? localHour >= startHour && localHour < endHour
    : localHour >= startHour || localHour < endHour;
}

export interface PushDispatchPlan {
  state: PushDispatchState;
  /** Nunca true aqui: plano não é entrega. Quem entrega é o sender, com recibo. */
  delivered: false;
  deviceCount: number;
  /** Aparelhos habilitados adiados pelo horário de silêncio deles. */
  deferredDeviceCount: number;
  targets: Array<{ deviceId: string; platform: string }>;
  dedupKey: string;
  collapseKey: string;
  ttlSeconds: number;
  /** Derivado interno p/ log/resumo. NÃO vai no data do push. */
  deepLink: string;
  payload: {
    badge?: number;
    title: string;
    body: string;
    /** Só {kind, recordId, tenantId} — ou {} sem destino seguro. Nunca PII. */
    data: Partial<PushDeepLinkPayload>;
  };
}

const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const MAX_TTL_SECONDS = 7 * 24 * 60 * 60;
const GENERIC_LOCK_SCREEN_TITLE = 'BirthHub 360';
const GENERIC_LOCK_SCREEN_BODY = 'Você tem uma nova notificação no BirthHub 360.';

/** Entidade → kind do payload: só formas exatas com aba mobile. Sem chute. */
const ENTITY_KIND: Readonly<Record<string, PushDeepLinkKind>> = Object.freeze({
  lead: 'lead',
  deal: 'deal',
  task: 'task',
  activity: 'activity',
  conversation: 'conversation',
});

/**
 * Payload de detalhe do plano, ou null sem destino seguro. Builder do Paco
 * rejeita id não opaco/PII (phoneE164, e-mail) e tenant não opaco; aqui a
 * rejeição degrada para push genérico — plano não lança por entidade ruim,
 * mas também nunca emite o id.
 */
function detailPayload(input: PushDispatchInput): PushDeepLinkPayload | null {
  const kind = input.entity ? ENTITY_KIND[input.entity] : undefined;
  if (!kind || !input.entityId) return null;
  try {
    return buildPushDeepLinkPayload({
      kind,
      recordId: input.entityId,
      tenantId: input.organizationId,
    });
  } catch {
    return null;
  }
}

export function planPushDispatch(input: PushDispatchInput): PushDispatchPlan {
  // Opt-out por dispositivo: aparelho desabilitado nunca é alvo. Silêncio é por
  // aparelho: quem está em quiet hours sai dos alvos (prioridade alta fura).
  const now = input.now ?? new Date();
  const enabledAll = input.devices.filter((device) => device.enabled !== false);
  const enabled = input.kind
    ? enabledAll.filter((device) => !device.disabledKinds?.includes(input.kind as string))
    : enabledAll;
  const devices =
    input.priority === 'high'
      ? enabled
      : enabled.filter(
          (device) => !device.quietHours || !isWithinQuietHours(device.quietHours, now),
        );
  const deferredDeviceCount = enabled.length - devices.length;
  const payloadDetail = detailPayload(input);
  const deepLink = payloadDetail
    ? buildMobileDeepLinkUrl(payloadDetail)
    : 'birthhub360://notifications';
  const dedupKey = createHash('sha256')
    .update(
      [
        input.organizationId,
        input.userId,
        input.notificationId ?? '',
        // Só kind/recordId opacos já validados; id PII nunca entra no hash/log.
        payloadDetail ? `${payloadDetail.kind}:${payloadDetail.recordId}` : '',
        input.title,
      ].join(':'),
    )
    .digest('hex');
  const ttlSeconds = Math.min(
    Math.max(Math.trunc(input.ttlSeconds ?? DEFAULT_TTL_SECONDS), 0),
    MAX_TTL_SECONDS,
  );

  const showBody =
    input.showBodyOnLockScreen ??
    (devices.length > 0 && devices.every((device) => device.showBodyOnLockScreen));
  const deferred =
    input.priority !== 'high' &&
    input.quietHours != null &&
    isWithinQuietHours(input.quietHours, now);
  const state: PushDispatchState =
    enabledAll.length === 0
      ? 'no_registered_devices'
      : enabled.length === 0
        ? 'muted_by_category'
        : devices.length === 0 || deferred
          ? 'deferred_quiet_hours'
          : input.providerConfigured
            ? 'ready_to_dispatch'
            : 'provider_not_configured';

  return {
    state,
    delivered: false,
    deviceCount: devices.length,
    deferredDeviceCount,
    // Alvos sem token: o sender resolve o token cifrado por deviceId no servidor.
    targets: devices.map((device) => ({
      deviceId: device.id,
      platform: device.platform,
    })),
    dedupKey,
    collapseKey: input.notificationId ?? dedupKey.slice(0, 32),
    ttlSeconds,
    deepLink,
    payload: {
      ...(input.unreadCount !== undefined
        ? { badge: Math.min(Math.max(Math.trunc(input.unreadCount), 0), 999) }
        : {}),
      // Título/corpo só aparecem se TODOS os alvos consentiram (um payload, vários aparelhos).
      title: showBody ? input.title.slice(0, 120) : GENERIC_LOCK_SCREEN_TITLE,
      body: showBody ? input.body.slice(0, 240) : GENERIC_LOCK_SCREEN_BODY,
      data: payloadDetail ? toPushData(payloadDetail) : {},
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

/**
 * Backoff do sender futuro: só erro transitório repete; poda/fatal retornam null.
 * Jitter determinístico pela dedupKey (mesmo plano, mesma agenda; sem thundering herd).
 */
export function nextRetryDelayMs(
  attempt: number,
  providerErrorCode: string,
  dedupKey: string,
): number | null {
  if (classifyPushProviderError(providerErrorCode) !== 'retry') return null;
  if (attempt < 1 || attempt > 5) return null;
  const base = Math.min(30_000 * 2 ** (attempt - 1), 30 * 60_000);
  const jitterSeed = Number.parseInt(dedupKey.slice(0, 8), 16) || 0;
  const jitter = jitterSeed % 10_000;
  return base + jitter;
}

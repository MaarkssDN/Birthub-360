import { prisma } from '../../../lib/prisma.js';
import type { NotificationKind } from '../../../shared/contracts/notification.contract.js';

/**
 * Preferências de notificação por usuário/canal (lote Novu descartado — Agente 66).
 * Sem registro salvo vale o padrão histórico: in-app ligado e imediato; e-mail/push
 * desligados até o usuário optar (opt-in), para não criar disparo externo novo por
 * omissão. Registro específico de `kind` prevalece sobre o geral do canal.
 */

export type NotificationChannel = 'in_app' | 'email' | 'push';
export type NotificationDigestFrequency = 'imediato' | 'diario' | 'semanal' | 'desligado';

export const NOTIFICATION_CHANNELS: NotificationChannel[] = ['in_app', 'email', 'push'];
export const DIGEST_FREQUENCIES: NotificationDigestFrequency[] = [
  'imediato',
  'diario',
  'semanal',
  'desligado',
];

export interface NotificationPreference {
  channel: NotificationChannel;
  kind: NotificationKind | null;
  enabled: boolean;
  digest: NotificationDigestFrequency;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  timezone: string;
}

export function defaultPreference(channel: NotificationChannel): NotificationPreference {
  return {
    channel,
    kind: null,
    enabled: channel === 'in_app',
    digest: 'imediato',
    quietHoursStart: null,
    quietHoursEnd: null,
    timezone: 'America/Sao_Paulo',
  };
}

/** Resolve a preferência efetiva: específica do kind > geral do canal > padrão. */
export function resolvePreference(
  rows: NotificationPreference[],
  channel: NotificationChannel,
  kind?: NotificationKind | null,
): NotificationPreference {
  const doCanal = rows.filter((r) => r.channel === channel);
  if (kind) {
    const especifica = doCanal.find((r) => r.kind === kind);
    if (especifica) return especifica;
  }
  return doCanal.find((r) => r.kind === null) ?? defaultPreference(channel);
}

const QUIET_HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidQuietHour(value: string | null | undefined): boolean {
  return value == null || QUIET_HOUR_RE.test(value);
}

/** Janela de silêncio pode cruzar a meia-noite (ex.: 22:00–07:00). */
export function isInQuietHours(
  pref: Pick<NotificationPreference, 'quietHoursStart' | 'quietHoursEnd'> & { timezone?: string },
  now: Date,
): boolean {
  if (!pref.quietHoursStart || !pref.quietHoursEnd) return false;
  if (pref.quietHoursStart === pref.quietHoursEnd) return false;
  let atual: string;
  try {
    atual = new Intl.DateTimeFormat('en-GB', {
      timeZone: pref.timezone ?? 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now);
  } catch {
    atual = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  if (pref.quietHoursStart < pref.quietHoursEnd) {
    return atual >= pref.quietHoursStart && atual < pref.quietHoursEnd;
  }
  return atual >= pref.quietHoursStart || atual < pref.quietHoursEnd;
}

type PreferenceDelegate = {
  findMany: (args: unknown) => Promise<NotificationPreference[]>;
  findFirst: (args: unknown) => Promise<(NotificationPreference & { id: string }) | null>;
  create: (args: unknown) => Promise<NotificationPreference & { id: string }>;
  update: (args: unknown) => Promise<NotificationPreference & { id: string }>;
};

function delegate(): PreferenceDelegate | null {
  const d = (prisma as unknown as { notificationPreference?: PreferenceDelegate })
    .notificationPreference;
  return d && typeof d.findMany === 'function' ? d : null;
}

/**
 * Lê as preferências salvas do usuário. Tabela ainda não migrada/cliente antigo
 * devolve lista vazia (= padrões), nunca quebra o caminho de notificar.
 */
export async function listPreferences(
  organizationId: string,
  userId: string,
): Promise<NotificationPreference[]> {
  const d = delegate();
  if (!d) return [];
  try {
    return await d.findMany({
      where: { organizationId, userId },
      select: {
        channel: true,
        kind: true,
        enabled: true,
        digest: true,
        quietHoursStart: true,
        quietHoursEnd: true,
        timezone: true,
      },
    });
  } catch {
    return [];
  }
}

/** Preferências efetivas (geral por canal, já com padrão aplicado) para a UI. */
export async function effectivePreferences(
  organizationId: string,
  userId: string,
): Promise<NotificationPreference[]> {
  const rows = await listPreferences(organizationId, userId);
  return NOTIFICATION_CHANNELS.map((channel) => resolvePreference(rows, channel, null));
}

export interface UpsertPreferenceInput {
  channel: NotificationChannel;
  kind?: NotificationKind | null;
  enabled: boolean;
  digest: NotificationDigestFrequency;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  timezone?: string;
}

export async function upsertPreference(
  organizationId: string,
  userId: string,
  input: UpsertPreferenceInput,
): Promise<NotificationPreference> {
  if (!NOTIFICATION_CHANNELS.includes(input.channel)) {
    throw new Error(`Canal inválido: ${input.channel}`);
  }
  if (!DIGEST_FREQUENCIES.includes(input.digest)) {
    throw new Error(`Frequência de digest inválida: ${input.digest}`);
  }
  if (!isValidQuietHour(input.quietHoursStart) || !isValidQuietHour(input.quietHoursEnd)) {
    throw new Error('Horário de silêncio deve estar no formato HH:MM.');
  }
  const d = delegate();
  if (!d) throw new Error('Preferências de notificação indisponíveis (tabela não migrada).');
  const kind = input.kind ?? null;
  const data = {
    enabled: input.enabled,
    digest: input.digest,
    quietHoursStart: input.quietHoursStart ?? null,
    quietHoursEnd: input.quietHoursEnd ?? null,
    timezone: input.timezone ?? 'America/Sao_Paulo',
  };
  const existing = await d.findFirst({ where: { organizationId, userId, channel: input.channel, kind } });
  if (existing) {
    return d.update({ where: { id: existing.id }, data });
  }
  try {
    return await d.create({ data: { organizationId, userId, channel: input.channel, kind, ...data } });
  } catch (err: any) {
    // Corrida entre dois upserts simultâneos (ressalva Pietro): o unique/partial
    // barra o segundo create com P2002 — relê o registro vencedor e atualiza.
    if (err?.code !== 'P2002') throw err;
    const winner = await d.findFirst({
      where: { organizationId, userId, channel: input.channel, kind },
    });
    if (!winner) throw err;
    return d.update({ where: { id: winner.id }, data });
  }
}

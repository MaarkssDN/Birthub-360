import { randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import type { NotificationKind } from '../../../shared/contracts/notification.contract.js';
import { notificationService } from '../notification.service.js';
import { sanitizeFreeTextVariable } from '../templates/sanitizer.js';

/**
 * Central de Notificações como destino de alertas P0–P2 (decisão de Marcelo
 * 2026-12-13 03:00, desenho em preparacao/59-alertas-multicanal-decisao.md).
 * Fase atual: destinatários SIMULADOS — este módulo não importa mailer nem push;
 * o despacho externo é só registrado como simulado na ocorrência. E-mail real
 * depende de prova com simulado + custódia SMTP (Marcelo/Safira).
 */

export type AlertSeverity = 'P0' | 'P1' | 'P2' | 'P3';
export type AlertState = 'aberta' | 'reconhecida' | 'resolvida';

export interface SimulatedDispatch {
  channel: 'email';
  destinatario: 'simulado';
  at: string;
  status: 'simulado';
}

export interface AlertOccurrence {
  id: string;
  dedupKey: string;
  alertname: string;
  entity: string;
  reason: string;
  severity: AlertSeverity;
  state: AlertState;
  responsavel: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastNotifiedAt: string | null;
  repetitions: number;
  recurrenceCount: number;
  previousOccurrenceId: string | null;
  resolution: { at: string; by: string; note: string } | null;
  notificationId: string | null;
  simulatedDispatches: SimulatedDispatch[];
}

export interface IngestAlertInput {
  organizationId: string;
  alertname: string;
  severity: AlertSeverity;
  entity: string;
  reason: string;
  responsavel?: string;
  count?: number;
}

export type IngestStatus = 'criada' | 'duplicado' | 'repetido' | 'reincidencia' | 'consolidado';

const KIND_BY_SEVERITY: Record<AlertSeverity, NotificationKind> = {
  P0: 'Erro',
  P1: 'Alerta',
  P2: 'Info',
  P3: 'Info',
};

/** Janela de repetição enquanto aberto sem reconhecimento (proposta do desenho). */
const REPEAT_WINDOW_MS: Record<AlertSeverity, number> = {
  P0: 60 * 60 * 1000,
  P1: 6 * 60 * 60 * 1000,
  P2: Number.POSITIVE_INFINITY,
  P3: Number.POSITIVE_INFINITY,
};

const RECURRENCE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REGISTRY_PREFIX = 'notifications.alerts.occurrence:';

export function alertDedupKey(input: {
  alertname: string;
  organizationId: string;
  entity: string;
  reason: string;
}): string {
  return [input.alertname, input.organizationId, input.entity, input.reason].join('|');
}

/** Canais decididos por severidade; e-mail aqui é sempre simulado nesta fase. */
export function channelsForSeverity(severity: AlertSeverity): ('central' | 'email-simulado')[] {
  if (severity === 'P0' || severity === 'P1') return ['central', 'email-simulado'];
  if (severity === 'P2') return ['central'];
  return [];
}

type SettingDelegate = {
  findFirst: (args: unknown) => Promise<{ id: string; value: unknown } | null>;
  findMany: (args: unknown) => Promise<{ value: unknown }[]>;
  create: (args: unknown) => Promise<{ id: string }>;
  update: (args: unknown) => Promise<unknown>;
};

function settings(): SettingDelegate {
  return (prisma as unknown as { setting: SettingDelegate }).setting;
}

async function loadOccurrence(
  organizationId: string,
  dedupKey: string,
): Promise<{ rowId: string; occurrence: AlertOccurrence } | null> {
  const row = await settings().findFirst({
    where: { organizationId, userId: null, key: `${REGISTRY_PREFIX}${dedupKey}` },
    select: { id: true, value: true },
  });
  if (!row) return null;
  return { rowId: row.id, occurrence: row.value as AlertOccurrence };
}

async function saveOccurrence(
  organizationId: string,
  rowId: string | null,
  occurrence: AlertOccurrence,
): Promise<void> {
  if (rowId) {
    await settings().update({ where: { id: rowId }, data: { value: occurrence } });
  } else {
    await settings().create({
      data: {
        organizationId,
        userId: null,
        key: `${REGISTRY_PREFIX}${occurrence.dedupKey}`,
        value: occurrence,
      },
    });
  }
}

async function notifyCentral(
  input: IngestAlertInput,
  occurrence: AlertOccurrence,
  now: Date,
): Promise<void> {
  // Sem PII/segredo e sem tenant no texto: alerta, severidade, entidade, razão, contagem.
  const reason = sanitizeFreeTextVariable(input.reason).cleanValue;
  const created = await notificationService.create({
    organizationId: input.organizationId,
    userId: null,
    kind: KIND_BY_SEVERITY[input.severity],
    entity: 'alert',
    entityId: occurrence.id,
    title: `[${input.severity}] ${input.alertname}`,
    body: `${input.entity} — ${reason}${input.count != null ? ` (contagem: ${input.count})` : ''}. Responsável: ${occurrence.responsavel}.`,
  });
  occurrence.notificationId = created?.id ?? occurrence.notificationId;
  occurrence.lastNotifiedAt = now.toISOString();
  if (channelsForSeverity(input.severity).includes('email-simulado')) {
    occurrence.simulatedDispatches.push({
      channel: 'email',
      destinatario: 'simulado',
      at: now.toISOString(),
      status: 'simulado',
    });
  }
}

export async function ingestAlert(
  input: IngestAlertInput,
  now = new Date(),
): Promise<{ status: IngestStatus; occurrence: AlertOccurrence }> {
  const dedupKey = alertDedupKey(input);
  const existing = await loadOccurrence(input.organizationId, dedupKey);
  const iso = now.toISOString();

  if (!existing) {
    const occurrence: AlertOccurrence = {
      id: randomUUID(),
      dedupKey,
      alertname: input.alertname,
      entity: input.entity,
      reason: input.reason,
      severity: input.severity,
      state: 'aberta',
      responsavel: input.responsavel ?? 'a definir',
      firstSeenAt: iso,
      lastSeenAt: iso,
      lastNotifiedAt: null,
      repetitions: 1,
      recurrenceCount: 0,
      previousOccurrenceId: null,
      resolution: null,
      notificationId: null,
      simulatedDispatches: [],
    };
    if (input.severity === 'P3') {
      await saveOccurrence(input.organizationId, null, occurrence);
      return { status: 'consolidado', occurrence };
    }
    await notifyCentral(input, occurrence, now);
    await saveOccurrence(input.organizationId, null, occurrence);
    return { status: 'criada', occurrence };
  }

  const { rowId, occurrence } = existing;
  occurrence.lastSeenAt = iso;
  occurrence.repetitions += 1;

  if (occurrence.state === 'resolvida') {
    const resolvedAt = occurrence.resolution ? new Date(occurrence.resolution.at).getTime() : 0;
    const withinRecurrence = now.getTime() - resolvedAt <= RECURRENCE_WINDOW_MS;
    if (withinRecurrence) {
      occurrence.state = 'aberta';
      occurrence.recurrenceCount += 1;
      occurrence.resolution = null;
    } else {
      occurrence.previousOccurrenceId = occurrence.id;
      occurrence.id = randomUUID();
      occurrence.state = 'aberta';
      occurrence.firstSeenAt = iso;
      occurrence.recurrenceCount = 0;
      occurrence.resolution = null;
    }
    if (input.severity !== 'P3') await notifyCentral(input, occurrence, now);
    await saveOccurrence(input.organizationId, rowId, occurrence);
    return { status: withinRecurrence ? 'reincidencia' : 'criada', occurrence };
  }

  const lastNotified = occurrence.lastNotifiedAt
    ? new Date(occurrence.lastNotifiedAt).getTime()
    : 0;
  const windowOpen =
    occurrence.state === 'aberta' &&
    input.severity !== 'P3' &&
    now.getTime() - lastNotified >= REPEAT_WINDOW_MS[input.severity];
  if (windowOpen) {
    await notifyCentral(input, occurrence, now);
    await saveOccurrence(input.organizationId, rowId, occurrence);
    return { status: 'repetido', occurrence };
  }

  await saveOccurrence(input.organizationId, rowId, occurrence);
  logger.info({ dedupKey, repetitions: occurrence.repetitions }, 'Alerta deduplicado na Central');
  return {
    status: input.severity === 'P3' ? 'consolidado' : 'duplicado',
    occurrence,
  };
}

export async function acknowledgeAlert(
  organizationId: string,
  dedupKey: string,
): Promise<AlertOccurrence | null> {
  const existing = await loadOccurrence(organizationId, dedupKey);
  if (!existing || existing.occurrence.state !== 'aberta') return existing?.occurrence ?? null;
  existing.occurrence.state = 'reconhecida';
  await saveOccurrence(organizationId, existing.rowId, existing.occurrence);
  return existing.occurrence;
}

export async function resolveAlert(
  organizationId: string,
  dedupKey: string,
  resolution: { by: string; note: string },
  now = new Date(),
): Promise<AlertOccurrence | null> {
  const existing = await loadOccurrence(organizationId, dedupKey);
  if (!existing) return null;
  existing.occurrence.state = 'resolvida';
  existing.occurrence.resolution = { at: now.toISOString(), ...resolution };
  await saveOccurrence(organizationId, existing.rowId, existing.occurrence);
  return existing.occurrence;
}

export async function listOccurrences(organizationId: string): Promise<AlertOccurrence[]> {
  const rows = await settings().findMany({
    where: { organizationId, userId: null, key: { startsWith: REGISTRY_PREFIX } },
    select: { value: true },
  });
  return rows.map((r) => r.value as AlertOccurrence);
}

export interface WeeklyConsolidation {
  windowStart: string;
  windowEnd: string;
  total: number;
  bySeverity: Record<AlertSeverity, number>;
  byState: Record<AlertOccurrence['state'], number>;
  repetitions: number;
  recurrences: number;
  simulatedDispatches: number;
  topAlertnames: Array<{ alertname: string; occurrences: number; repetitions: number }>;
}

/**
 * Relatório consolidado semanal (P3 da decisão multicanal): agrega as
 * ocorrências com atividade na janela de 7 dias. Só leitura, sem envio —
 * o despacho do relatório (e-mail) depende da custódia SMTP.
 */
export function buildWeeklyConsolidation(
  occurrences: AlertOccurrence[],
  now = new Date(),
): WeeklyConsolidation {
  const windowEnd = now.getTime();
  const windowStart = windowEnd - 7 * 24 * 60 * 60 * 1000;
  const inWindow = occurrences.filter((o) => {
    const last = new Date(o.lastSeenAt).getTime();
    return last >= windowStart && last <= windowEnd;
  });
  const bySeverity: WeeklyConsolidation['bySeverity'] = { P0: 0, P1: 0, P2: 0, P3: 0 };
  const byState: WeeklyConsolidation['byState'] = { aberta: 0, reconhecida: 0, resolvida: 0 };
  const byName = new Map<string, { occurrences: number; repetitions: number }>();
  let repetitions = 0;
  let recurrences = 0;
  let simulatedDispatches = 0;
  for (const o of inWindow) {
    bySeverity[o.severity] += 1;
    byState[o.state] += 1;
    repetitions += o.repetitions;
    recurrences += o.recurrenceCount;
    simulatedDispatches += o.simulatedDispatches.length;
    const entry = byName.get(o.alertname) ?? { occurrences: 0, repetitions: 0 };
    entry.occurrences += 1;
    entry.repetitions += o.repetitions;
    byName.set(o.alertname, entry);
  }
  return {
    windowStart: new Date(windowStart).toISOString(),
    windowEnd: new Date(windowEnd).toISOString(),
    total: inWindow.length,
    bySeverity,
    byState,
    repetitions,
    recurrences,
    simulatedDispatches,
    topAlertnames: [...byName.entries()]
      .map(([alertname, v]) => ({ alertname, ...v }))
      .sort((a, b) => b.repetitions - a.repetitions)
      .slice(0, 10),
  };
}

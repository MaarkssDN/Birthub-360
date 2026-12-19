import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import type { NotificationKind } from '../../../shared/contracts/notification.contract.js';
import { sanitizeFreeTextVariable } from '../templates/sanitizer.js';
import {
  isInQuietHours,
  listPreferences,
  type NotificationChannel,
  type NotificationDigestFrequency,
  resolvePreference,
} from '../preferences/preference.service.js';

/**
 * Digest de notificações (lote Novu descartado — Agente 66): resumo periódico por
 * usuário/canal a partir do inbox existente, sem copiar corpo de notificação para
 * fora (só contagem por tipo + títulos sanitizados). Idempotência por janela via
 * registro em Setting: reprocessar a mesma janela não reenvia.
 */

export interface DigestItem {
  kind: NotificationKind;
  title: string;
  createdAt: Date;
}

export interface DigestSummary {
  total: number;
  porKind: Record<string, number>;
  titulos: string[];
  texto: string;
}

const MAX_TITULOS = 10;

export function buildDigest(items: DigestItem[]): DigestSummary {
  const porKind: Record<string, number> = {};
  for (const item of items) porKind[item.kind] = (porKind[item.kind] ?? 0) + 1;
  const titulos = items
    .slice(0, MAX_TITULOS)
    .map((item) => sanitizeFreeTextVariable(item.title).cleanValue);
  const linhas = [
    `Você tem ${items.length} notificação(ões) não lida(s) no Birth Hub 360.`,
    ...Object.entries(porKind).map(([kind, n]) => `- ${kind}: ${n}`),
    ...titulos.map((t) => `• ${t}`),
    'Abra o sino de notificações na plataforma para ver os detalhes.',
  ];
  return { total: items.length, porKind, titulos, texto: linhas.join('\n') };
}

/** Chave da janela: diária = data local; semanal = ano-semana ISO aproximada. */
export function digestWindowKey(
  frequency: NotificationDigestFrequency,
  now: Date,
): string | null {
  if (frequency === 'diario') {
    return `d-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  if (frequency === 'semanal') {
    const inicioAno = new Date(now.getFullYear(), 0, 1);
    const semana = Math.floor((now.getTime() - inicioAno.getTime()) / (7 * 24 * 60 * 60 * 1000));
    return `s-${now.getFullYear()}-${semana}`;
  }
  return null;
}

export type DigestSender = (input: {
  organizationId: string;
  userId: string;
  channel: NotificationChannel;
  summary: DigestSummary;
}) => Promise<void>;

export interface RunDigestResult {
  status: 'enviado' | 'sem-itens' | 'desligado' | 'silencio' | 'ja-enviado' | 'bloqueado';
  total: number;
}

type SettingDelegate = {
  findFirst: (args: unknown) => Promise<{ id: string; value: unknown } | null>;
  create: (args: unknown) => Promise<unknown>;
};

function settingDelegate(): SettingDelegate | null {
  const d = (prisma as unknown as { setting?: SettingDelegate }).setting;
  return d && typeof d.findFirst === 'function' ? d : null;
}

/**
 * Roda o digest de um usuário/canal. `isChannelOptedOut` (opt-out externo, Agente 69)
 * prevalece sobre a preferência: bloqueado nunca envia, mesmo com preferência ligada.
 */
export async function runDigestForUser(input: {
  organizationId: string;
  userId: string;
  channel: NotificationChannel;
  sender: DigestSender;
  isChannelOptedOut?: () => Promise<boolean>;
  now?: Date;
}): Promise<RunDigestResult> {
  const now = input.now ?? new Date();
  const rows = await listPreferences(input.organizationId, input.userId);
  const pref = resolvePreference(rows, input.channel, null);
  if (!pref.enabled || pref.digest === 'desligado' || pref.digest === 'imediato') {
    return { status: 'desligado', total: 0 };
  }
  if (isInQuietHours(pref, now)) return { status: 'silencio', total: 0 };
  if (input.isChannelOptedOut && (await input.isChannelOptedOut())) {
    return { status: 'bloqueado', total: 0 };
  }

  const janela = digestWindowKey(pref.digest, now);
  const idempotencyKey = `notifications.digest.sent:${input.channel}:${janela}`;
  const settings = settingDelegate();
  if (settings) {
    const jaEnviado = await settings.findFirst({
      where: { organizationId: input.organizationId, userId: input.userId, key: idempotencyKey },
      select: { id: true, value: true },
    });
    if (jaEnviado) return { status: 'ja-enviado', total: 0 };
  }

  const desde =
    pref.digest === 'diario'
      ? new Date(now.getTime() - 24 * 60 * 60 * 1000)
      : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const items = await prisma.notification.findMany({
    where: {
      organizationId: input.organizationId,
      OR: [{ userId: input.userId }, { userId: null }],
      readAt: null,
      createdAt: { gte: desde },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { kind: true, title: true, createdAt: true },
  });
  if (items.length === 0) return { status: 'sem-itens', total: 0 };

  const summary = buildDigest(items as DigestItem[]);
  await input.sender({
    organizationId: input.organizationId,
    userId: input.userId,
    channel: input.channel,
    summary,
  });

  if (settings) {
    try {
      await settings.create({
        data: {
          organizationId: input.organizationId,
          userId: input.userId,
          key: idempotencyKey,
          value: { sentAt: now.toISOString(), total: summary.total },
        },
      });
    } catch (err) {
      // Resumo já saiu; falhar ao registrar não pode derrubar o job — a próxima
      // janela é outra chave, e duplicar dentro da mesma janela é o risco aceito
      // registrado aqui em vez de mascarado.
      logger.warn({ err, idempotencyKey }, 'Digest enviado sem registrar idempotência');
    }
  }
  return { status: 'enviado', total: summary.total };
}

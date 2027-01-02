/**
 * N23 — Timeline unificada do cliente (45 Otto, Squad 40).
 *
 * `timeline.service.ts` já pagina eventos prontos (CALL/EMAIL/WHATSAPP/NOTE/
 * STAGE_CHANGE/MEETING), mas nenhum código mesclava os canais nessa linha:
 * cada canal chegava com id, data e direção próprios e a tela teria de
 * deduplicar, ordenar e agrupar sozinha. Este módulo é esse mesclador, puro
 * e aditivo: recebe eventos brutos dos canais de UM tenant/lead e devolve a
 * linha única, sem corpo de mensagem (só resumo curto já sanitizado pela
 * origem) e sem inventar evento que a origem não mandou.
 */

export type UnifiedChannel =
  | 'EMAIL'
  | 'WHATSAPP'
  | 'CALL'
  | 'MEETING'
  | 'TASK'
  | 'NOTE'
  | 'STAGE_CHANGE';

export interface ChannelEventInput {
  /** Fonte do evento, ex.: 'gmail', 'whatsapp', 'voice', 'agenda', 'crm'. */
  source: string;
  /** Id do evento na fonte; junto com `source` é a chave de deduplicação. */
  externalId: string;
  tenantId: string;
  leadId: string;
  channel: UnifiedChannel;
  /** 'in' = cliente falou; 'out' = time falou; 'system' = registro interno. */
  direction: 'in' | 'out' | 'system';
  summary: string;
  occurredAt: Date;
  /** Reunião/tarefa futura: entra como próximo compromisso, não como histórico. */
  scheduledFor?: Date;
}

export interface UnifiedTimelineEvent {
  /** Id estável da linha: `${source}:${externalId}`. */
  id: string;
  source: string;
  externalId: string;
  tenantId: string;
  leadId: string;
  channel: UnifiedChannel;
  channelLabel: string;
  direction: 'in' | 'out' | 'system';
  summary: string;
  occurredAt: Date;
  scheduledFor: Date | null;
  isFutureCommitment: boolean;
}

export interface UnifiedTimelineDay {
  /** Dia civil em America/Sao_Paulo, `AAAA-MM-DD`. */
  day: string;
  events: UnifiedTimelineEvent[];
}

export interface UnifiedTimeline {
  /** Histórico, do mais recente para o mais antigo. */
  events: UnifiedTimelineEvent[];
  days: UnifiedTimelineDay[];
  countsByChannel: Record<UnifiedChannel, number>;
  /** Última interação real (in/out); nota/etapa interna não conta. */
  lastInteractionAt: Date | null;
  daysSinceLastInteraction: number | null;
  /** Reunião/tarefa futura mais próxima, se houver. */
  nextCommitment: UnifiedTimelineEvent | null;
  /** Quantos eventos repetidos (mesma fonte+id) foram descartados. */
  duplicatesDropped: number;
}

export const CHANNEL_LABELS: Record<UnifiedChannel, string> = {
  EMAIL: 'E-mail',
  WHATSAPP: 'WhatsApp',
  CALL: 'Ligação',
  MEETING: 'Reunião',
  TASK: 'Tarefa',
  NOTE: 'Nota',
  STAGE_CHANGE: 'Mudança de etapa',
};

const MAX_SUMMARY_LENGTH = 280;
const DAY_MS = 86_400_000;

function cleanId(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function buildUnifiedTimeline(params: {
  tenantId: string;
  leadId: string;
  events: ChannelEventInput[];
  /** Relógio injetável para teste; padrão: agora. */
  now?: Date;
}): UnifiedTimeline {
  const tenantId = cleanId(params.tenantId);
  const leadId = cleanId(params.leadId);
  if (!tenantId || !leadId) {
    throw new Error('tenantId e leadId são obrigatórios para a timeline unificada.');
  }
  const now = params.now ?? new Date();
  if (!validDate(now)) throw new Error('now inválido na timeline unificada.');

  const byKey = new Map<string, UnifiedTimelineEvent>();
  let duplicatesDropped = 0;

  for (const raw of params.events) {
    // Evento de outro tenant/lead nunca entra disfarçado: é histórico de
    // outra conta. Falha visível (§30), não descarte silencioso.
    if (cleanId(raw.tenantId) !== tenantId || cleanId(raw.leadId) !== leadId) {
      throw new Error('Evento de outro tenant/lead na timeline unificada.');
    }
    const source = cleanId(raw.source).toLowerCase();
    const externalId = cleanId(raw.externalId);
    if (!source || !externalId) {
      throw new Error('Evento sem fonte/id externo na timeline unificada.');
    }
    if (!(raw.channel in CHANNEL_LABELS)) {
      throw new Error(`Canal desconhecido na timeline unificada: ${String(raw.channel)}`);
    }
    if (!validDate(raw.occurredAt)) {
      throw new Error('Evento com occurredAt inválido na timeline unificada.');
    }
    if (raw.scheduledFor !== undefined && !validDate(raw.scheduledFor)) {
      throw new Error('Evento com scheduledFor inválido na timeline unificada.');
    }
    const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
    if (!summary) throw new Error('Evento sem resumo na timeline unificada.');

    const key = `${source}:${externalId}`;
    if (byKey.has(key)) {
      // Mesmo evento vindo de webhook + sync: uma linha só, e a repetição
      // fica contada em vez de sumir sem rastro.
      duplicatesDropped += 1;
      continue;
    }
    const scheduledFor = raw.scheduledFor ?? null;
    byKey.set(key, {
      id: key,
      source,
      externalId,
      tenantId,
      leadId,
      channel: raw.channel,
      channelLabel: CHANNEL_LABELS[raw.channel],
      direction: raw.direction,
      summary:
        summary.length > MAX_SUMMARY_LENGTH
          ? `${summary.slice(0, MAX_SUMMARY_LENGTH - 1)}…`
          : summary,
      occurredAt: raw.occurredAt,
      scheduledFor,
      isFutureCommitment:
        scheduledFor !== null && scheduledFor.getTime() > now.getTime(),
    });
  }

  const all = [...byKey.values()];
  const history = all
    .filter((event) => !event.isFutureCommitment)
    .sort(
      (a, b) =>
        b.occurredAt.getTime() - a.occurredAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  const nextCommitment =
    all
      .filter((event) => event.isFutureCommitment)
      .sort(
        (a, b) =>
          (a.scheduledFor?.getTime() ?? 0) - (b.scheduledFor?.getTime() ?? 0) ||
          a.id.localeCompare(b.id),
      )[0] ?? null;

  const countsByChannel = Object.fromEntries(
    Object.keys(CHANNEL_LABELS).map((channel) => [channel, 0]),
  ) as Record<UnifiedChannel, number>;
  for (const event of history) countsByChannel[event.channel] += 1;

  const days: UnifiedTimelineDay[] = [];
  for (const event of history) {
    const day = dayFormatter.format(event.occurredAt);
    const last = days[days.length - 1];
    if (last && last.day === day) last.events.push(event);
    else days.push({ day, events: [event] });
  }

  const lastInteraction =
    history.find((event) => event.direction === 'in' || event.direction === 'out') ??
    null;

  return {
    events: history,
    days,
    countsByChannel,
    lastInteractionAt: lastInteraction?.occurredAt ?? null,
    daysSinceLastInteraction: lastInteraction
      ? Math.max(
          0,
          Math.floor((now.getTime() - lastInteraction.occurredAt.getTime()) / DAY_MS),
        )
      : null,
    nextCommitment,
    duplicatesDropped,
  };
}

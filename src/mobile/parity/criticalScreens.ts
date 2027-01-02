/**
 * N81 — Paridade das telas críticas no mobile (86 Alana, Squad 80).
 *
 * Núcleo puro de view-model das três telas críticas — pipeline, tarefas e
 * inbox — para a UI compacta (`src/mobile/ui/CriticalScreensCompact.tsx`) e
 * para qualquer shell mobile que consuma `MobileCrm360ParityClient`.
 *
 * Regras (§23/§25/§30): nenhuma métrica fabricada. Valor ausente/inválido não
 * vira zero no total da etapa (é contado à parte); data inválida é "sem
 * prazo", nunca "hoje"; espera de inbox sem timestamp válido é `null`, nunca
 * 0. Estados de tela explícitos: loading, empty, error, stale e ready.
 */

export type MobileScreenState = 'loading' | 'empty' | 'error' | 'stale' | 'ready';

export interface MobileScreenStateInput {
  isLoading: boolean;
  errorMessage?: string | null;
  itemCount: number;
  /** Epoch ms da última sincronização bem-sucedida; null = nunca sincronizou. */
  lastSyncedAt?: number | null;
  now?: number;
  /** Idade máxima (ms) antes de a tela ser marcada como desatualizada. */
  staleAfterMs?: number;
}

export const DEFAULT_STALE_AFTER_MS = 5 * 60 * 1000;

export function resolveMobileScreenState(input: MobileScreenStateInput): MobileScreenState {
  if (input.errorMessage) return 'error';
  if (input.isLoading && input.itemCount === 0) return 'loading';
  if (input.itemCount === 0) return 'empty';
  const now = input.now ?? Date.now();
  const staleAfterMs = input.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  if (input.lastSyncedAt == null || now - input.lastSyncedAt > staleAfterMs) return 'stale';
  return 'ready';
}

/* ------------------------------------------------------------------ */
/* Pipeline                                                            */
/* ------------------------------------------------------------------ */

export interface MobilePipelineDealInput {
  id: string;
  title: string;
  company?: string | null;
  stageId: string;
  stageLabel: string;
  /** Valor em reais; null/ausente = sem valor informado (não é zero). */
  valueBrl?: number | null;
  /** Epoch ms da última interação; usado só para sinalizar negócio parado. */
  lastInteractionAt?: number | null;
}

export interface MobilePipelineDealView {
  id: string;
  title: string;
  company: string | null;
  valueBrl: number | null;
  valueLabel: string;
  isStale: boolean;
  staleDays: number | null;
}

export interface MobilePipelineStageView {
  stageId: string;
  stageLabel: string;
  deals: MobilePipelineDealView[];
  dealCount: number;
  /** Soma apenas dos valores informados; null quando nenhum foi informado. */
  totalValueBrl: number | null;
  totalValueLabel: string;
  dealsWithoutValue: number;
  staleCount: number;
}

export interface MobilePipelineView {
  stages: MobilePipelineStageView[];
  totalDeals: number;
  staleDeals: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_STALE_DEAL_DAYS = 7;

export function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function validValue(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function buildMobilePipelineView(
  deals: readonly MobilePipelineDealInput[],
  options: { now?: number; staleAfterDays?: number } = {},
): MobilePipelineView {
  const now = options.now ?? Date.now();
  const staleAfterMs = (options.staleAfterDays ?? DEFAULT_STALE_DEAL_DAYS) * DAY_MS;
  const stages: MobilePipelineStageView[] = [];
  const byStage = new Map<string, MobilePipelineStageView>();
  let staleDeals = 0;

  for (const deal of deals) {
    let stage = byStage.get(deal.stageId);
    if (!stage) {
      stage = {
        stageId: deal.stageId,
        stageLabel: deal.stageLabel,
        deals: [],
        dealCount: 0,
        totalValueBrl: null,
        totalValueLabel: 'Sem valor informado',
        dealsWithoutValue: 0,
        staleCount: 0,
      };
      byStage.set(deal.stageId, stage);
      stages.push(stage);
    }
    const value = validValue(deal.valueBrl);
    const last = deal.lastInteractionAt;
    const hasLast = typeof last === 'number' && Number.isFinite(last);
    const staleDays = hasLast ? Math.floor((now - (last as number)) / DAY_MS) : null;
    const isStale = hasLast && now - (last as number) > staleAfterMs;
    if (isStale) {
      stage.staleCount += 1;
      staleDeals += 1;
    }
    if (value === null) {
      stage.dealsWithoutValue += 1;
    } else {
      stage.totalValueBrl = (stage.totalValueBrl ?? 0) + value;
    }
    stage.deals.push({
      id: deal.id,
      title: deal.title,
      company: deal.company?.trim() ? deal.company.trim() : null,
      valueBrl: value,
      valueLabel: value === null ? 'Sem valor' : formatBrl(value),
      isStale,
      staleDays: isStale ? staleDays : null,
    });
    stage.dealCount = stage.deals.length;
  }

  for (const stage of stages) {
    stage.totalValueLabel =
      stage.totalValueBrl === null ? 'Sem valor informado' : formatBrl(stage.totalValueBrl);
  }

  return { stages, totalDeals: deals.length, staleDeals };
}

/* ------------------------------------------------------------------ */
/* Tarefas                                                             */
/* ------------------------------------------------------------------ */

export type MobileTaskBucket = 'overdue' | 'today' | 'upcoming' | 'noDueDate';

export interface MobileTaskInput {
  id: string;
  title: string;
  /** ISO 8601 ou epoch ms; inválido/ausente = sem prazo. */
  dueAt?: string | number | null;
  done?: boolean;
  leadName?: string | null;
}

export interface MobileTaskView {
  id: string;
  title: string;
  leadName: string | null;
  bucket: MobileTaskBucket;
  dueLabel: string;
}

export interface MobileTasksView {
  overdue: MobileTaskView[];
  today: MobileTaskView[];
  upcoming: MobileTaskView[];
  noDueDate: MobileTaskView[];
  /** Pendentes na ordem de ação: vencidas, hoje, próximas, sem prazo. */
  queue: MobileTaskView[];
  pendingCount: number;
  overdueCount: number;
}

function parseDueAt(dueAt: string | number | null | undefined): number | null {
  if (typeof dueAt === 'number') return Number.isFinite(dueAt) ? dueAt : null;
  if (typeof dueAt === 'string' && dueAt.trim()) {
    const parsed = Date.parse(dueAt);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function startOfDay(epochMs: number): number {
  const date = new Date(epochMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function buildMobileTasksView(
  tasks: readonly MobileTaskInput[],
  options: { now?: number } = {},
): MobileTasksView {
  const now = options.now ?? Date.now();
  const todayStart = startOfDay(now);
  const tomorrowStart = todayStart + DAY_MS;
  const buckets: Record<MobileTaskBucket, { view: MobileTaskView; due: number | null }[]> = {
    overdue: [],
    today: [],
    upcoming: [],
    noDueDate: [],
  };

  for (const task of tasks) {
    if (task.done) continue;
    const due = parseDueAt(task.dueAt);
    let bucket: MobileTaskBucket;
    let dueLabel: string;
    if (due === null) {
      bucket = 'noDueDate';
      dueLabel = 'Sem prazo';
    } else if (due < todayStart) {
      bucket = 'overdue';
      const days = Math.max(1, Math.floor((todayStart - startOfDay(due)) / DAY_MS));
      dueLabel = days === 1 ? 'Venceu ontem' : `Venceu há ${days} dias`;
    } else if (due < tomorrowStart) {
      bucket = 'today';
      dueLabel = 'Vence hoje';
    } else {
      bucket = 'upcoming';
      dueLabel = `Vence em ${new Date(due).toLocaleDateString('pt-BR')}`;
    }
    buckets[bucket].push({
      due,
      view: {
        id: task.id,
        title: task.title,
        leadName: task.leadName?.trim() ? task.leadName.trim() : null,
        bucket,
        dueLabel,
      },
    });
  }

  const sortByDue = (items: { view: MobileTaskView; due: number | null }[]) =>
    items
      .slice()
      .sort((a, b) => (a.due ?? Number.MAX_SAFE_INTEGER) - (b.due ?? Number.MAX_SAFE_INTEGER))
      .map((item) => item.view);

  const overdue = sortByDue(buckets.overdue);
  const today = sortByDue(buckets.today);
  const upcoming = sortByDue(buckets.upcoming);
  const noDueDate = buckets.noDueDate.map((item) => item.view);
  const queue = [...overdue, ...today, ...upcoming, ...noDueDate];

  return {
    overdue,
    today,
    upcoming,
    noDueDate,
    queue,
    pendingCount: queue.length,
    overdueCount: overdue.length,
  };
}

/* ------------------------------------------------------------------ */
/* Inbox                                                               */
/* ------------------------------------------------------------------ */

export interface MobileInboxThreadInput {
  id: string;
  contactName: string;
  channel: string;
  preview?: string | null;
  unreadCount?: number | null;
  /** Epoch ms da última mensagem recebida aguardando resposta. */
  waitingSince?: number | null;
}

export interface MobileInboxThreadView {
  id: string;
  contactName: string;
  channelLabel: string;
  preview: string | null;
  unreadCount: number;
  isUnread: boolean;
  waitingMinutes: number | null;
  waitingLabel: string | null;
}

export interface MobileInboxView {
  threads: MobileInboxThreadView[];
  unreadThreads: number;
  totalUnread: number;
}

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  voice: 'Ligação',
  phone: 'Ligação',
  instagram: 'Instagram',
  facebook: 'Facebook',
  sms: 'SMS',
  chat: 'Chat',
};

export function channelLabelPtBr(channel: string): string {
  const key = channel.trim().toLowerCase();
  return CHANNEL_LABELS[key] ?? (channel.trim() || 'Canal não informado');
}

export function buildMobileInboxView(
  threads: readonly MobileInboxThreadInput[],
  options: { now?: number } = {},
): MobileInboxView {
  const now = options.now ?? Date.now();
  const views: MobileInboxThreadView[] = threads.map((thread) => {
    const unread =
      typeof thread.unreadCount === 'number' && Number.isFinite(thread.unreadCount)
        ? Math.max(0, Math.floor(thread.unreadCount))
        : 0;
    const waitingSince = thread.waitingSince;
    const waitingMinutes =
      typeof waitingSince === 'number' && Number.isFinite(waitingSince) && waitingSince <= now
        ? Math.floor((now - waitingSince) / 60000)
        : null;
    let waitingLabel: string | null = null;
    if (waitingMinutes !== null) {
      if (waitingMinutes < 60) waitingLabel = `Aguardando há ${waitingMinutes} min`;
      else if (waitingMinutes < 24 * 60)
        waitingLabel = `Aguardando há ${Math.floor(waitingMinutes / 60)} h`;
      else waitingLabel = `Aguardando há ${Math.floor(waitingMinutes / (24 * 60))} dias`;
    }
    return {
      id: thread.id,
      contactName: thread.contactName,
      channelLabel: channelLabelPtBr(thread.channel),
      preview: thread.preview?.trim() ? thread.preview.trim() : null,
      unreadCount: unread,
      isUnread: unread > 0,
      waitingMinutes,
      waitingLabel,
    };
  });

  views.sort((a, b) => {
    if (a.isUnread !== b.isUnread) return a.isUnread ? -1 : 1;
    return (b.waitingMinutes ?? -1) - (a.waitingMinutes ?? -1);
  });

  return {
    threads: views,
    unreadThreads: views.filter((thread) => thread.isUnread).length,
    totalUnread: views.reduce((sum, thread) => sum + thread.unreadCount, 0),
  };
}

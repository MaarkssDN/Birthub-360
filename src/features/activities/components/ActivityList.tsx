import { motion } from 'framer-motion';
// Títulos violet P03 (escopo .p03-surface) — ver p03-titles.css (cascata [data-page-accent])
import '../../../styles/page-accents/p03-titles.css';
import {
  Activity as ActivityIcon,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '../../../components/feedback/index.js';
import { Button } from '../../../components/ui/Button.js';
import { useUIState } from '../../../hooks/use-ui-state.js';
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { useActivities } from '../../../hooks/useDatabase.js';
import { api, downloadFile } from '../../../lib/api.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { leadsDB } from '../../../lib/db.js';
import type { PaletteIntent } from '../../../lib/paletteIntent.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import { toast } from '../../../lib/toast.js';
import type { Activity, Lead } from '../../../types/index.js';
import {
  ACTIVITY_OBSERVATIONS_MAX,
  ACTIVITY_OWNER_MAX,
  civilDateInActivityZone,
  formatReminderLabel,
  isActivityOverdue,
  summarizeReminders,
  templateTargetCivilDate,
  validateActivityForm,
} from '../domain/activityFormDate.js';
import {
  activityListSearchKey,
  cleanActivityListFilter,
  cleanActivityStatus,
  matchesActivityListFilter,
} from '../domain/activityListFilter.js';
import {
  activityLeadLabel,
  activityListDateLabel,
  normalizeActivityListSnapshots,
  normalizeDueReminders,
  normalizeFollowUpTemplates,
  normalizeLeadSearchResults,
} from '../domain/activityListSnapshot.js';

interface DueReminder {
  activity: Activity;
  dueAt: string;
  overdue: boolean;
  minutesUntilDue: number;
}

const TYPE_ICONS: Record<string, React.JSX.Element> = {
  ligação: <Phone className="w-4 h-4" />,
  'e-mail': <Mail className="w-4 h-4" />,
  whatsapp: <MessageCircle className="w-4 h-4" />,
  reunião: <Users className="w-4 h-4" />,
  visita: <MapPin className="w-4 h-4" />,
  'follow-up': <RefreshCw className="w-4 h-4" />,
  tarefa: <CheckSquare className="w-4 h-4" />,
};

// Sete cores categóricas (uma por tipo de atividade) — precisam de mais distinções do que os
// tokens semânticos do projeto (success/warning/danger/info) cobrem, então usam a paleta padrão do
// Tailwind, mas cada uma precisa do par `dark:` que faltava (achado do Piloto 015): sem isso, os
// badges ficavam com fundo claro sólido sobre o app em tema escuro.
const TYPE_COLORS: Record<string, string> = {
  ligação:
    'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-900',
  'e-mail':
    'bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-900',
  whatsapp:
    'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900',
  reunião:
    'bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-950/30 dark:text-violet-300 dark:border-violet-900',
  visita:
    'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900',
  'follow-up':
    'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-900',
  tarefa:
    'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900',
};

// Status tem significado semântico direto (pendente=alerta, concluída=sucesso) — usa os tokens do
// projeto em vez de cor categórica própria, alinhado ao mesmo badge já corrigido em
// CompanyDetail.tsx (Piloto 014).
const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-warning/10 text-warning-active dark:text-warning border-warning/20',
  done: 'bg-success/10 text-emerald-700 dark:text-success border-success/20',
  cancelled: 'bg-surface-2 text-ink-2 border-line',
  // pt-BR variants
  Pendente: 'bg-warning/10 text-warning-active dark:text-warning border-warning/20',
  Concluída: 'bg-success/10 text-emerald-700 dark:text-success border-success/20',
  Cancelada: 'bg-surface-2 text-ink-2 border-line',
};

const ACTIVITY_TYPES = [
  'Ligação',
  'E-mail',
  'WhatsApp',
  'Reunião',
  'Visita',
  'Follow-up',
  'Tarefa',
];

interface FollowUpTemplate {
  id: string;
  title: string;
  type: string;
  defaultTime: string;
  description: string;
  suggestedOffsetDays: number;
}

function SkeletonCard() {
  return (
    <div className="bg-surface rounded-[1.75rem] border border-line p-6 motion-safe:animate-pulse space-y-3">
      <div className="flex items-center justify-between">
        <div className="h-4 bg-surface-2 rounded-full w-24" />
        <div className="h-5 bg-surface-2 rounded-full w-20" />
      </div>
      <div className="h-3 bg-surface-2 rounded-full w-40 mt-1" />
      <div className="h-10 bg-surface-2 rounded-2xl w-full mt-2" />
      <div className="flex gap-2 mt-3">
        <div className="h-8 bg-surface-2 rounded-xl flex-1" />
        <div className="h-8 bg-surface-2 rounded-xl w-10" />
      </div>
    </div>
  );
}

interface NewActivityForm {
  type: string;
  date: string;
  time: string;
  owner: string;
  observations: string;
  leadId: string;
  recurrenceFrequency: '' | 'daily' | 'weekly' | 'monthly';
  recurrenceCount: number;
}

const EMPTY_RECURRENCE = { recurrenceFrequency: '' as const, recurrenceCount: 4 };

function leadLabel(lead: Lead): string {
  return activityLeadLabel(lead);
}

export function ActivityList() {
  const { activities, loading, error, refetch, createActivity, updateActivity, deleteActivity } =
    useActivities({ limit: 100 });
  const { currentUser } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterMineOnly, setFilterMineOnly] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [templates, setTemplates] = useState<FollowUpTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [reminders, setReminders] = useState<DueReminder[]>([]);

  // Lembretes do próprio usuário (GET /activities/reminders, frente 3): o
  // endpoint existia sem consumidor de UI. Falha aqui não derruba a agenda —
  // banner some e o erro fica no log do cliente.
  // biome-ignore lint/correctness/useExhaustiveDependencies: recarrega quando a lista muda (criar/concluir/adiar)
  useEffect(() => {
    let cancelled = false;
    api
      .get<DueReminder[]>('/api/activities/reminders?withinHours=24')
      .then((data) => {
        if (!cancelled) setReminders(Array.isArray(data) ? normalizeDueReminders(data) : []);
      })
      .catch((err) => clientLogger.error({ err }, 'Error loading activity reminders'));
    return () => {
      cancelled = true;
    };
  }, [activities.length]);
  const location = useLocation();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirmDialog();

  // GET /api/activities/templates já existia (ActivityUseCases.getFollowUpTemplates), testado, mas
  // sem nenhum consumidor de UI — esta tela duplicava a mesma lista como constante local, já
  // divergente em um dos textos (achado do Piloto 015). Busca sob demanda, na abertura do modal.
  useEffect(() => {
    if (!isTemplatesOpen || templates.length > 0) return;
    setTemplatesLoading(true);
    api
      .get<FollowUpTemplate[]>('/api/activities/templates')
      .then((data) => setTemplates(normalizeFollowUpTemplates(data)))
      .catch(() => toast.error('Falha ao carregar os modelos de follow-up.'))
      .finally(() => setTemplatesLoading(false));
  }, [isTemplatesOpen, templates.length]);

  // Busca de Lead para vincular a atividade — leadId é obrigatório no schema (FK não-nula), mas o
  // formulário nunca tinha um campo para preenchê-lo: toda submissão daqui sempre falhava na
  // validação Zod (`leadId: z.string()`) antes mesmo de chegar no banco. Achado real do Piloto 015
  // — a única tela de criação de atividade do app inteiro estava, na prática, impossível de usar.
  const [leadSearch, setLeadSearch] = useState('');
  const [leadResults, setLeadResults] = useState<Lead[]>([]);
  const [leadSearchLoading, setLeadSearchLoading] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  useEffect(() => {
    // Busca colada com artefato de cópia: só-invisível não consulta e
    // fullwidth/invisível vai limpo à API (FIX-AGENDA-43).
    const cleanLeadSearch = cleanActivityListFilter(leadSearch) ?? '';
    if (!isFormOpen || selectedLead || !cleanLeadSearch) {
      setLeadResults([]);
      return;
    }
    let cancelled = false;
    setLeadSearchLoading(true);
    const timer = window.setTimeout(() => {
      leadsDB
        .list({ search: cleanLeadSearch, limit: 8 })
        .then((res) => {
          if (!cancelled) setLeadResults(normalizeLeadSearchResults(res.data));
        })
        .catch(() => {
          if (!cancelled) setLeadResults([]);
        })
        .finally(() => {
          if (!cancelled) setLeadSearchLoading(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [leadSearch, isFormOpen, selectedLead]);

  useEffect(() => {
    const intent = location.state as PaletteIntent | null;
    if (intent?.type === 'open-create') {
      setIsFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location, navigate]);

  const [form, setForm] = useState<NewActivityForm>({
    type: 'Ligação',
    // toISOString().split('T')[0] escorregava um dia em fusos negativos à noite (vira UTC).
    date: civilDateInActivityZone(new Date()), // hoje civil em São Paulo
    time: '',
    owner: currentUser?.name || '',
    observations: '',
    leadId: '',
    ...EMPTY_RECURRENCE,
  });

  // MEL-32 (Agente 23): memoizado — o grid renderiza até 100 cards com motion e
  // `filtered` era recomputado a cada render (inclusive digitação no formulário,
  // que não depende do filtro).
  const normalizedActivities = useMemo(
    () => normalizeActivityListSnapshots(activities),
    [activities],
  );
  const uiState = useUIState({
    isLoading: loading && activities.length === 0,
    isFetching: loading,
    isError: Boolean(error),
    hasData: activities.length > 0,
    isEmpty: !loading && activities.length === 0,
  });

  const filtered = useMemo(() => {
    // Owner/tipo/observações legados e termo colado com artefato de cópia
    // (fullwidth/invisível) casam a forma limpa (FIX-AGENDA-43).
    return normalizedActivities.filter((a) =>
      matchesActivityListFilter(a, {
        mineOnly: filterMineOnly,
        currentUserName: currentUser?.name,
        searchTerm,
      }),
    );
  }, [normalizedActivities, filterMineOnly, currentUser?.name, searchTerm]);

  const handleToggleStatus = async (a: Activity) => {
    // Status legado com artefato de cópia é o status real: sem limpar,
    // concluída era concluída de novo em vez de reabrir (FIX-AGENDA-43).
    const isDone = cleanActivityStatus(a.status) === 'Concluída';
    try {
      await updateActivity(a.id, { status: isDone ? 'Pendente' : 'Concluída' });
      // Som de sucesso só depois de gravar — antes tocava mesmo se a
      // atualização falhasse (rejeição não tratada, sem feedback).
      SoundFX.play(isDone ? 'confirm' : 'success');
    } catch (error) {
      clientLogger.error({ err: error }, 'Error toggling activity status');
      toast.error(
        error instanceof Error ? error.message : 'Falha ao atualizar o status da atividade.',
      );
    }
  };

  const handleSnooze = async (activityId: string, duration: '2h' | 'tomorrow' | 'next_week') => {
    try {
      SoundFX.play('confirm');
      await api.post(`/api/activities/${activityId}/snooze`, { duration });
      toast.success(
        duration === '2h'
          ? '⏰ Atividade adiada em +2 horas!'
          : duration === 'tomorrow'
            ? '⏰ Atividade adiada para amanhã às 09:00!'
            : '⏰ Atividade adiada para a próxima semana!',
      );
      refetch();
    } catch {
      toast.error('Erro ao adiar atividade');
    }
  };

  const handleApplyTemplate = (tpl: FollowUpTemplate) => {
    setForm({
      type: tpl.type,
      // Dia civil de São Paulo + offset: setDate/toLocalDateInputValue usavam
      // o fuso do navegador e deslocavam o alvo à noite/fora do Brasil.
      date: templateTargetCivilDate(tpl.suggestedOffsetDays),
      time: tpl.defaultTime,
      owner: currentUser?.name || form.owner,
      observations: `[${tpl.title}] ${tpl.description}`,
      leadId: '',
      ...EMPTY_RECURRENCE,
    });
    setSelectedLead(null);
    setLeadSearch('');
    setIsTemplatesOpen(false);
    setIsFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (
      !(await confirm({
        title: 'Excluir atividade',
        description: 'Excluir esta atividade?',
        confirmLabel: 'Excluir',
        variant: 'danger',
      }))
    )
      return;
    try {
      await deleteActivity(id);
      toast.success('Atividade excluída.');
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Error deleting activity');
      toast.error(error instanceof Error ? error.message : 'Falha ao excluir a atividade.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateActivityForm({
      leadId: form.leadId,
      owner: form.owner || currentUser?.name || '',
      observations: form.observations,
      date: form.date,
    });
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setIsSaving(true);
    try {
      await createActivity({
        type: form.type as import('../../../lib/zod.js').ActivityType,
        // Data CIVIL crua: o backend interpreta date-only como dia civil em
        // America/Sao_Paulo. Converter para instante no fuso do navegador
        // deslocava o dia para quem está fora desse fuso.
        date: form.date,
        time: form.time || null,
        // Sem fallback fabricado: owner vazio é rejeitado pelo backend (ownerGuard)
        // em vez de gravar um responsável fictício.
        owner: form.owner || currentUser?.name || '',
        observations: form.observations || null,
        leadId: form.leadId,
        status: 'Pendente' as import('../../../lib/zod.js').ActivityStatus,
        ...(form.recurrenceFrequency
          ? {
              recurrence: {
                frequency: form.recurrenceFrequency,
                interval: 1,
                count: Math.min(52, Math.max(2, form.recurrenceCount || 2)),
              },
            }
          : {}),
      });
      setIsFormOpen(false);
      setForm({
        type: 'Ligação',
        date: civilDateInActivityZone(new Date()), // hoje civil em São Paulo
        time: '',
        owner: currentUser?.name || '',
        observations: '',
        leadId: '',
        ...EMPTY_RECURRENCE,
      });
      setSelectedLead(null);
      setLeadSearch('');
    } catch (error) {
      // Sem catch, a rejeição do POST era silenciosa: formulário aberto, sem
      // toast e sem saber se gravou (toggle/delete/snooze já tratavam).
      clientLogger.error({ err: error }, 'Error creating activity');
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar a atividade.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      className="p03-surface flex-1 overflow-y-auto bg-transparent p-6 md:p-8"
    >
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface/75 backdrop-blur-xl p-6 rounded-3xl border border-brand/25">
          <div>
            <h1 className="text-2xl font-black text-title-violet tracking-tight">
              Agenda & Tarefas
            </h1>
            <p className="text-xs text-ink-2 mt-0.5 font-medium">
              {loading
                ? 'Carregando compromissos...'
                : `${filtered.length} atividade${filtered.length !== 1 ? 's' : ''} no funil`}
            </p>

            {/* Filtro por Vendedor */}
            <div className="inline-flex items-center gap-1 p-1 mt-3 bg-surface-2 rounded-xl border border-line">
              <button
                type="button"
                onClick={() => {
                  SoundFX.play('navigate');
                  setFilterMineOnly(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${!filterMineOnly ? 'bg-brand-active text-on-brand' : 'text-ink-2 hover:text-ink'}`}
              >
                Equipe Toda
              </button>
              <button
                type="button"
                onClick={() => {
                  SoundFX.play('navigate');
                  setFilterMineOnly(true);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${filterMineOnly ? 'bg-brand-active text-on-brand' : 'text-ink-2 hover:text-ink'}`}
              >
                Minhas Atividades {currentUser?.name ? `(${currentUser.name})` : ''}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search */}
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-ink-2 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar atividades..."
                className="w-full sm:w-48 bg-surface-2 border border-line rounded-xl pl-9 pr-3 py-2 text-xs text-ink font-semibold focus:ring-2 focus:ring-brand focus:outline-none"
              />
            </div>

            {/* Templates Rápidos de Follow-up */}
            <button
              type="button"
              onClick={() => {
                SoundFX.play('focus');
                setIsTemplatesOpen(true);
              }}
              className="flex items-center gap-1.5 bg-surface-2 hover:bg-surface-3 border border-line text-ink font-bold text-xs px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
              title="Criar atividade com templates rápidos pós-demo e negociação"
            >
              <Sparkles className="w-4 h-4 text-ink-2" />
              <span>Modelos Rápidos</span>
            </button>

            {/* Baixar Agenda (.ics) — /api/activities/feed.ics exige sessão autenticada (cookie);
                um app externo fazendo *subscribe* por URL nunca envia esse cookie, então copiar o
                link e prometer "sincronizar" funcionava só na primeira busca manual, nunca de
                verdade como assinatura periódica. Ver mesma correção em Calendar.tsx.
                O servidor ignora `?owner=` (feed é sempre do usuário autenticado — ver
                ActivityController.getIcalFeed), então o download vai sem query string. */}
            <button
              type="button"
              onClick={() => {
                SoundFX.play('confirm');
                const icsUrl = `${window.location.origin}/api/activities/feed.ics`;
                downloadFile(icsUrl, 'agenda.ics').catch((err) => {
                  toast.error(err instanceof Error ? err.message : 'Falha ao baixar a agenda.');
                });
              }}
              className="flex items-center gap-1.5 bg-surface-2 hover:bg-surface-3 border border-line text-ink font-bold text-xs px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
              title="Baixar agenda em .ics para importar no Google Agenda / Outlook"
            >
              <Download className="w-4 h-4 text-ink-2" />
              <span>Baixar Agenda (.ics)</span>
            </button>

            {/* Nova Atividade */}
            <button
              type="button"
              onClick={() => {
                SoundFX.play('focus');
                setIsFormOpen(true);
              }}
              className="flex items-center gap-1.5 bg-brand-active text-on-brand font-black text-xs px-4 py-2 rounded-xl shadow-md hover:brightness-110 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Nova Atividade
            </button>
          </div>
        </div>

        {/* Lembretes: vencidas e vencendo em 24h, só do usuário autenticado */}
        {reminders.length > 0 &&
          (() => {
            const summary = summarizeReminders(reminders);
            return (
              <div className="p-4 rounded-2xl bg-surface/75 border border-brand/25 space-y-2">
                <p className="text-xs font-black text-ink">
                  ⏰ {summary.overdue > 0 && `${summary.overdue} vencida(s)`}
                  {summary.overdue > 0 && summary.upcoming > 0 && ' · '}
                  {summary.upcoming > 0 && `${summary.upcoming} vencendo em 24h`}
                </p>
                <ul className="space-y-1">
                  {reminders.slice(0, 3).map((r) => (
                    <li key={r.activity.id} className="text-xs font-semibold text-ink-2">
                      {r.activity.type}
                      {r.activity.time ? ` às ${r.activity.time}` : ''} —{' '}
                      <span className={r.overdue ? 'text-danger-active dark:text-danger' : ''}>
                        {formatReminderLabel(r.minutesUntilDue)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}

        {/* Error State */}
        {error && (
          <div className="p-4 rounded-2xl bg-danger/10 border border-danger/20 flex items-center gap-3 text-danger-active dark:text-danger text-sm font-semibold">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
            <button
              type="button"
              onClick={refetch}
              className="ml-auto text-xs underline cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        {/* Estados canônicos: erro/refetch com atividades exibidas não escondem a grade */}
        {uiState.kind === 'error' && (
          <ErrorState
            title="Erro ao carregar atividades"
            message={error ?? undefined}
            onRetry={refetch}
          />
        )}
        {(uiState.kind === 'stale' || (uiState.kind === 'empty' && uiState.isStale)) && (
          <StaleDataIndicator
            message="Falha ao atualizar — exibindo as atividades já carregadas."
            onRefresh={refetch}
            isRefreshing={uiState.isRefreshing}
          />
        )}

        {uiState.kind === 'loading' && (
          <LoadingState
            variant="skeleton"
            label="Carregando compromissos…"
            skeleton={
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {[...Array(6)].map((_, i) => (
                  <SkeletonCard key={i} />
                ))}
              </div>
            }
          />
        )}

        {uiState.kind === 'empty' && !loading && (
          <EmptyState
            title="Nenhuma atividade encontrada"
            description='Clique em "Nova Atividade" ou use "Modelos Rápidos" para agendar tarefas pós-demo.'
            icon={<Calendar className="h-5 w-5" />}
            actionLabel="Criar Primeira Atividade"
            onAction={() => setIsFormOpen(true)}
          />
        )}

        {activities.length > 0 && filtered.length === 0 && !loading && (
          <EmptyState
            title="Nenhuma atividade para este filtro"
            description="Ajuste a busca ou limpe os filtros para ver as atividades carregadas."
            icon={<Search className="h-5 w-5" />}
          />
        )}

        {/* Activity Cards Grid */}
        {filtered.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((a, idx) => {
              const typeKey = activityListSearchKey(a.type);
              const typeIcon = TYPE_ICONS[typeKey] ?? <ActivityIcon className="w-4 h-4" />;
              const typeColor = TYPE_COLORS[typeKey] ?? 'bg-surface-2 text-ink-2 border-line';
              const cleanStatus = cleanActivityStatus(a.status);
              const statusStyle =
                STATUS_STYLES[cleanStatus] ?? 'bg-surface-2 text-ink-2 border-line';
              const isDone = cleanStatus === 'Concluída';
              // `a.date` chega como ISO completo do banco — `new Date(`${a.date}T12:00:00`)`
              // gerava "Invalid Date" em todo card. O instante gravado já é a meia-noite local
              // do dia combinado, então formatar direto no fuso do navegador dá o dia certo.
              const formattedDate = activityListDateLabel(a.date);

              return (
                <motion.div
                  key={a.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  className={`bg-surface backdrop-blur-lg rounded-[1.75rem] border border-line shadow-sm hover:shadow-md transition-colors duration-[var(--dur-base,240ms)] p-5 flex flex-col justify-between space-y-3 ${isDone ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={`flex items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full border ${typeColor}`}
                    >
                      {typeIcon} {a.type}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusStyle}`}
                    >
                      {isDone
                        ? 'Concluída'
                        : cleanStatus === 'Cancelada'
                          ? 'Cancelada'
                          : isActivityOverdue(a)
                            ? 'Vencida'
                            : 'Pendente'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[11px] text-ink-2 font-semibold">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{formattedDate}</span>
                      {a.time && (
                        <>
                          <Clock className="w-3.5 h-3.5 ml-1" />
                          <span>{a.time}</span>
                        </>
                      )}
                    </div>
                    {a.owner && <p className="text-xs text-ink-2 font-bold">👤 {a.owner}</p>}
                    {a.observations && (
                      <p className="text-xs text-ink font-medium leading-relaxed line-clamp-3">
                        {a.observations}
                      </p>
                    )}
                  </div>

                  {/* Snooze & Status Actions */}
                  <div className="space-y-2 pt-2 border-t border-line">
                    {!isDone && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-ink-2 font-bold uppercase shrink-0 flex items-center gap-0.5">
                          <Moon className="w-3 h-3 text-brand" /> Adiar:
                        </span>
                        <div className="grid grid-cols-3 gap-1 flex-1">
                          <button
                            type="button"
                            onClick={() => handleSnooze(a.id, '2h')}
                            className="text-[10px] font-semibold py-1 px-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 border border-line text-ink transition-colors text-center"
                            title="Adiar em +2 horas"
                          >
                            +2h
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSnooze(a.id, 'tomorrow')}
                            className="text-[10px] font-semibold py-1 px-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 border border-line text-ink transition-colors text-center"
                            title="Adiar para amanhã às 09:00"
                          >
                            Amanhã
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSnooze(a.id, 'next_week')}
                            className="text-[10px] font-semibold py-1 px-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 border border-line text-ink transition-colors text-center"
                            title="Adiar para próxima semana"
                          >
                            Próx. Sem
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(a)}
                        className={`flex-1 flex items-center justify-center gap-1.5 text-[11px] font-extrabold py-2 rounded-xl border transition-colors cursor-pointer ${
                          isDone
                            ? 'bg-surface-2 text-ink-2 border-line hover:bg-warning/10 hover:text-warning-active dark:hover:text-warning hover:border-warning/20'
                            : 'bg-success/10 text-emerald-700 border-success/20 hover:bg-success/20 dark:text-success'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isDone ? 'Reabrir' : 'Marcar Concluída'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(a.id)}
                        aria-label="Excluir atividade"
                        className="p-2 rounded-xl bg-danger/10 text-danger-active dark:text-danger border border-danger/20 hover:bg-danger/20 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de Modelos Rápidos de Follow-up */}
      {isTemplatesOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.24, ease: 'easeOut' }}
            className="bg-surface rounded-3xl shadow-2xl border border-line w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-ink-2" />
                <h3 className="text-base font-black text-title-violet">
                  Modelos de Follow-up Comercial
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsTemplatesOpen(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-xl text-ink-2 hover:text-ink hover:bg-surface-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-ink-2">
              Selecione um roteiro pré-configurado de follow-up para preencher a atividade
              instantaneamente:
            </p>

            <div className="space-y-2.5">
              {templatesLoading ? (
                <div className="flex items-center justify-center py-8 text-ink-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : (
                templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl)}
                    className="w-full text-left p-3.5 rounded-2xl bg-surface-2/50 hover:bg-brand/10 border border-line hover:border-brand transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-xs text-ink">{tpl.title}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface border border-line font-bold text-ink-2">
                        {tpl.type} · +{tpl.suggestedOffsetDays}d
                      </span>
                    </div>
                    <p className="text-xs text-ink-2 leading-relaxed">{tpl.description}</p>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}

      {/* Nova Atividade Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.24, ease: 'easeOut' }}
            className="bg-surface rounded-[2.5rem] shadow-2xl border border-line w-full max-w-lg p-8 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-title-violet">Nova Atividade</h3>
              <button
                type="button"
                onClick={() => {
                  setIsFormOpen(false);
                  setSelectedLead(null);
                  setLeadSearch('');
                  setForm((f) => ({ ...f, leadId: '' }));
                }}
                aria-label="Fechar"
                className="p-2 rounded-xl bg-surface-2 hover:bg-line cursor-pointer transition-colors"
              >
                <X className="w-4 h-4 text-ink-2" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="relative">
                <label
                  htmlFor="activity-lead"
                  className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                >
                  Negócio Vinculado *
                </label>
                {selectedLead ? (
                  <div className="flex items-center justify-between gap-2 bg-surface-2 border border-brand/30 rounded-2xl px-4 py-3">
                    <span className="text-xs font-bold text-ink truncate">
                      {leadLabel(selectedLead)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLead(null);
                        setForm({ ...form, leadId: '' });
                        setLeadSearch('');
                      }}
                      aria-label="Trocar negócio vinculado"
                      className="text-ink-2 hover:text-ink shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      id="activity-lead"
                      type="text"
                      value={leadSearch}
                      onChange={(e) => setLeadSearch(e.target.value)}
                      placeholder="Buscar negócio por título, empresa ou contato..."
                      className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                      autoComplete="off"
                      required
                    />
                    {leadSearchLoading && (
                      <div className="absolute right-3 top-9">
                        <Loader2 className="w-4 h-4 animate-spin text-ink-2" />
                      </div>
                    )}
                    {leadResults.length > 0 && (
                      <div className="absolute z-10 mt-1 w-full bg-surface border border-line rounded-2xl shadow-xl max-h-48 overflow-y-auto">
                        {leadResults.map((lead) => (
                          <button
                            key={lead.id}
                            type="button"
                            onClick={() => {
                              setSelectedLead(lead);
                              setForm({ ...form, leadId: lead.id });
                              setLeadResults([]);
                            }}
                            className="w-full text-left px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-2 transition-colors border-b border-line last:border-b-0"
                          >
                            {leadLabel(lead)}
                          </button>
                        ))}
                      </div>
                    )}
                    {!leadSearchLoading &&
                      (cleanActivityListFilter(leadSearch) ?? '').length > 0 &&
                      leadResults.length === 0 && (
                        <p className="text-[11px] text-ink-2 mt-1">
                          Nenhum negócio encontrado para &quot;{leadSearch}&quot;.
                        </p>
                      )}
                  </>
                )}
              </div>

              <div>
                <label
                  htmlFor="activity-type"
                  className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                >
                  Tipo de Atividade
                </label>
                <select
                  id="activity-type"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                >
                  {ACTIVITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="activity-date"
                    className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                  >
                    Data
                  </label>
                  <input
                    id="activity-date"
                    name="activity-date"
                    type="date"
                    min={toLocalDateInputValue(new Date())}
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="activity-time"
                    className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                  >
                    Hora (opcional)
                  </label>
                  <input
                    id="activity-time"
                    name="activity-time"
                    type="time"
                    value={form.time}
                    onChange={(e) => setForm({ ...form, time: e.target.value })}
                    className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="activity-owner"
                  className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                >
                  Responsável
                </label>
                <input
                  id="activity-owner"
                  type="text"
                  maxLength={ACTIVITY_OWNER_MAX}
                  value={form.owner}
                  onChange={(e) => setForm({ ...form, owner: e.target.value })}
                  placeholder="Nome do responsável"
                  className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="activity-recurrence"
                    className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                  >
                    Repetir
                  </label>
                  <select
                    id="activity-recurrence"
                    value={form.recurrenceFrequency}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        recurrenceFrequency: e.target
                          .value as NewActivityForm['recurrenceFrequency'],
                      })
                    }
                    className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                  >
                    <option value="">Não repetir</option>
                    <option value="daily">Diariamente</option>
                    <option value="weekly">Semanalmente</option>
                    <option value="monthly">Mensalmente</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="activity-recurrence-count"
                    className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                  >
                    Ocorrências (2-52)
                  </label>
                  <input
                    id="activity-recurrence-count"
                    type="number"
                    min={2}
                    max={52}
                    disabled={!form.recurrenceFrequency}
                    value={form.recurrenceCount}
                    onChange={(e) => setForm({ ...form, recurrenceCount: Number(e.target.value) })}
                    className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none disabled:opacity-50"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="activity-observations"
                  className="block text-[11px] font-black text-ink-2 uppercase mb-1"
                >
                  Observações
                </label>
                <textarea
                  id="activity-observations"
                  maxLength={ACTIVITY_OBSERVATIONS_MAX}
                  value={form.observations}
                  onChange={(e) => setForm({ ...form, observations: e.target.value })}
                  placeholder="Detalhes da atividade..."
                  rows={3}
                  className="w-full bg-surface-2 border border-line rounded-2xl px-4 py-3 text-xs font-semibold text-ink focus:ring-2 focus:ring-brand focus:outline-none resize-none"
                />
              </div>

              <Button type="submit" loading={isSaving} className="w-full">
                {!isSaving && <Save className="w-4 h-4 mr-2" />}
                {isSaving ? 'Salvando...' : 'Salvar Atividade'}
              </Button>
            </form>
          </motion.div>
        </div>
      )}

      {dialog}
    </motion.div>
  );
}

import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CircleCheck,
  CircleX,
  Cpu,
  Info,
  Loader2,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { PageTitleCard } from '../../../components/ui/PageTitleCard.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { useBrandAccent } from '../../../hooks/useBrandAccent.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { toast } from '../../../lib/toast.js';
import {
  type NotificationDigestFrequency,
  type NotificationItem,
  type NotificationKind,
  type AlertOccurrence,
  type NotificationPreference,
  notificationsApi,
  relativeTime,
} from '../notifications.api.js';

const CHANNEL_LABEL: Record<NotificationPreference['channel'], string> = {
  in_app: 'Na plataforma (sino)',
  email: 'E-mail',
  push: 'Push',
};

/**
 * Cores de status, sempre acompanhadas de ícone e do texto do título — a severidade nunca é
 * comunicada só pela cor. Tons `-300` do Tailwind eram feitos pra fundo escuro e nunca tiveram
 * contraste medido contra `--surface` claro — o design system já resolveu exatamente essa
 * combinação com os tokens semânticos + variante `-active` (achado do Piloto 021).
 */
const KIND_STYLE: Record<NotificationKind, { icon: typeof Info; color: string }> = {
  Info: { icon: Info, color: 'text-info-active dark:text-info' },
  Sucesso: { icon: CircleCheck, color: 'text-success-active dark:text-success' },
  Alerta: { icon: TriangleAlert, color: 'text-warning-active dark:text-warning' },
  Erro: { icon: CircleX, color: 'text-danger-active dark:text-danger' },
};

const PAGE_SIZE = 50;

/**
 * K1 (aceite Marcelo 00:19): severidade identificada por texto e hierarquia visual —
 * nunca só pela cor. P0/P1 com peso e tamanho maiores; P2/P3 discretos.
 */
const SEVERITY_STYLE: Record<
  AlertOccurrence['severity'],
  { label: string; className: string }
> = {
  P0: {
    label: 'P0 · Crítico',
    className:
      'bg-danger/15 text-danger-active dark:text-danger border border-danger/40 text-xs font-bold px-2 py-1',
  },
  P1: {
    label: 'P1 · Alto',
    className:
      'bg-warning/15 text-warning-active dark:text-warning border border-warning/40 text-xs font-bold px-2 py-1',
  },
  P2: {
    label: 'P2 · Médio',
    className:
      'bg-info/10 text-info-active dark:text-info border border-info/30 text-[11px] font-semibold px-2 py-0.5',
  },
  P3: {
    label: 'P3 · Baixo',
    className:
      'bg-surface-2 text-ink-2 border border-line text-[11px] font-medium px-2 py-0.5',
  },
};

/**
 * K2 (aceite Marcelo 00:19): nome técnico do alerta vira rótulo claro. Conhecidos têm
 * tradução própria; desconhecidos são humanizados (CamelCase → palavras) sem inventar
 * significado novo.
 */
const ALERT_LABEL: Record<string, string> = {
  BitrixSyncFailuresHigh: 'Falhas de sincronização do Bitrix em alta',
  BitrixDriftScanIncomplete: 'Verificação de divergências do Bitrix incompleta',
};

export function alertLabel(alertname: string): string {
  return (
    ALERT_LABEL[alertname] ??
    alertname
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim()
  );
}

export function Notifications() {
  const accent = useBrandAccent();
  const { currentUser } = useAuth();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  // DELETE de uma notificação broadcast (userId: null, "para toda a organização") agora exige
  // ADMIN/GESTOR no backend — antes qualquer usuário podia apagar um alerta de equipe antes dos
  // outros verem (achado real do Piloto 021, não um desalinhamento de UI vs backend comum: a
  // regra em si não existia até este piloto).
  const canManageBroadcast =
    !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR']);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [kindFilter, setKindFilter] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreference[]>([]);
  const [occurrences, setOccurrences] = useState<AlertOccurrence[]>([]);
  // K4 (aceite Marcelo 00:19): carregando, falha e ausência de alertas são estados
  // distintos e visíveis — falha nunca some igual a "nenhum alerta".
  const [alertsState, setAlertsState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (unreadOnly: boolean, kind?: string, q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await notificationsApi.list(unreadOnly, { limit: PAGE_SIZE, offset: 0, kind, q: q?.trim() || undefined });
      setItems(data.items);
      setUnread(data.unread);
      setHasMore(data.items.length === PAGE_SIZE);
    } catch (err: any) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const data = await notificationsApi.list(onlyUnread, {
        limit: PAGE_SIZE,
        offset: items.length,
        kind: kindFilter,
        q: search.trim() || undefined,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...data.items.filter((i) => !seen.has(i.id))];
      });
      setUnread(data.unread);
      setHasMore(data.items.length === PAGE_SIZE);
    } catch (err: any) {
      setError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [items.length, onlyUnread, kindFilter, search]);

  useEffect(() => {
    void load(onlyUnread, kindFilter, search);
  }, [load, onlyUnread, kindFilter, search]);

  // Realtime genérico: o backend publica evento SSE a cada notificação criada;
  // aqui só recarregamos a lista (o payload não carrega título nem corpo).
  useEffect(() => {
    const source = new EventSource('/api/notifications/stream', { withCredentials: true });
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { type?: string };
        if (payload.type === 'notification') void load(onlyUnread, kindFilter, search);
      } catch {
        // Frame não-JSON (heartbeat) — ignorar.
      }
    };
    return () => source.close();
  }, [load, onlyUnread, kindFilter, search]);

  useEffect(() => {
    notificationsApi
      .preferences()
      .then((data) => setPreferences(data.preferences))
      .catch(() => setPreferences([]));
  }, []);

  const loadOccurrences = useCallback(async () => {
    setAlertsState('loading');
    setAlertsError(null);
    try {
      const data = await notificationsApi.alerts();
      setOccurrences(data.occurrences);
      setAlertsState('ready');
    } catch (err: any) {
      setAlertsError((err as Error).message);
      setAlertsState('error');
    }
  }, []);

  useEffect(() => {
    void loadOccurrences();
  }, [loadOccurrences]);

  const actOnOccurrence = useCallback(
    async (occurrence: AlertOccurrence, action: 'ack' | 'resolve') => {
      try {
        if (action === 'ack') await notificationsApi.ackAlert(occurrence.dedupKey);
        else await notificationsApi.resolveAlert(occurrence.dedupKey);
        await loadOccurrences();
      } catch (err: any) {
        toast.error((err as Error).message);
      }
    },
    [loadOccurrences],
  );

  const savePreference = useCallback(async (preference: NotificationPreference) => {
    setPreferences((prev) =>
      prev.map((p) => (p.channel === preference.channel ? preference : p)),
    );
    try {
      await notificationsApi.savePreference(preference);
    } catch (err: any) {
      toast.error((err as Error).message);
      const data = await notificationsApi.preferences().catch(() => null);
      if (data) setPreferences(data.preferences);
    }
  }, []);

  const markRead = useCallback(
    async (item: NotificationItem) => {
      if (item.readAt) return;
      const anterior = items;
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)),
      );
      setUnread((u) => Math.max(0, u - 1));
      try {
        await notificationsApi.markRead(item.id);
      } catch (err: any) {
        setItems(anterior);
        setUnread((u) => u + 1);
        toast.error((err as Error).message);
      }
    },
    [items],
  );

  const markAllRead = useCallback(async () => {
    try {
      const { count } = await notificationsApi.markAllRead();
      toast.success(
        count === 0 ? 'Nada pendente.' : `${count} notificação(ões) marcada(s) como lida(s).`,
      );
      await load(onlyUnread, kindFilter, search);
    } catch (err: any) {
      toast.error((err as Error).message);
    }
  }, [load, onlyUnread, kindFilter, search]);

  const remove = useCallback(
    async (item: NotificationItem) => {
      // Excluir é irreversível (diferente de marcar como lida) — nenhum outro achado deste piloto
      // mudou isso, mas o próprio módulo nunca teve confirmação nenhuma antes de apagar, ao
      // contrário do restante do app (achado do Piloto 021).
      const confirmed = await confirm({
        title: 'Excluir notificação',
        description: `Excluir a notificação "${item.title}"?`,
        confirmLabel: 'Excluir',
        variant: 'danger',
      });
      if (!confirmed) return;
      setBusyId(item.id);
      try {
        await notificationsApi.remove(item.id);
        setItems((prev) => prev.filter((n) => n.id !== item.id));
        if (!item.readAt) setUnread((u) => Math.max(0, u - 1));
      } catch (err: any) {
        toast.error((err as Error).message);
      } finally {
        setBusyId(null);
      }
    },
    [confirm],
  );

  return (
    <div className="flex-1 overflow-y-auto bg-transparent p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <PageTitleCard
          title="Notificações"
          subtitle={
            loading
              ? 'Carregando…'
              : unread === 0
                ? 'Tudo em dia'
                : `${unread} não lida${unread === 1 ? '' : 's'}`
          }
          icon={<Bell className="h-5 w-5" />}
          accent="warning"
          actions={
            <>
              <div className="flex items-center rounded-xl border border-line overflow-hidden">
                {[
                  { label: 'Todas', value: false },
                  { label: 'Não lidas', value: true },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setOnlyUnread(opt.value)}
                    aria-pressed={onlyUnread === opt.value}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                      onlyUnread === opt.value
                        ? `${accent.bg} text-on-brand`
                        : 'text-ink-2 hover:text-ink hover:bg-surface-2'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => void markAllRead()}
                disabled={loading || unread === 0}
              >
                <CheckCheck className="w-4 h-4 mr-2" /> Marcar todas
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por tipo">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar no título ou texto…"
            aria-label="Buscar notificações"
            className="px-2.5 py-1 rounded-full text-xs border border-line bg-surface text-ink placeholder:text-ink-2"
          />
          {[undefined, 'Info', 'Sucesso', 'Alerta', 'Erro'].map((kind) => (
            <button
              key={kind ?? 'todos'}
              type="button"
              onClick={() => setKindFilter(kind)}
              aria-pressed={kindFilter === kind}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                kindFilter === kind
                  ? `${accent.bg} text-on-brand border-transparent`
                  : 'text-ink-2 border-line hover:text-ink hover:bg-surface-2'
              }`}
            >
              {kind ?? 'Todos os tipos'}
            </button>
          ))}
        </div>

        <Card padding="lg" className="space-y-3">
          <h2 className="text-sm font-semibold text-ink">Alertas (Central P0–P3)</h2>
          {alertsState === 'loading' && (
            <p role="status" className="flex items-center gap-2 text-sm text-ink-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando alertas…
            </p>
          )}
          {alertsState === 'error' && (
            <div role="alert" className="space-y-2">
              <p className="flex items-center gap-2 text-sm text-ink">
                <AlertTriangle className="w-4 h-4 shrink-0 text-danger-active dark:text-danger" />
                Não foi possível carregar os alertas{alertsError ? `: ${alertsError}` : ''}. O
                restante da caixa continua acessível.
              </p>
              <Button type="button" variant="outline" onClick={() => void loadOccurrences()}>
                Tentar novamente
              </Button>
            </div>
          )}
          {alertsState === 'ready' && occurrences.length === 0 && (
            <p role="status" className="text-sm text-ink-2">
              Nenhum alerta no momento.
            </p>
          )}
          {alertsState === 'ready' &&
            occurrences.map((occurrence) => {
              const severity = SEVERITY_STYLE[occurrence.severity];
              return (
                <div
                  key={occurrence.id}
                  className="flex flex-wrap items-center gap-3 text-sm text-ink-2"
                >
                  <span
                    className={`inline-flex items-center rounded-full ${severity.className}`}
                    aria-label={`Severidade ${severity.label}`}
                  >
                    {severity.label}
                  </span>
                  <span className="font-semibold text-ink">{alertLabel(occurrence.alertname)}</span>
                  <span>
                    {occurrence.state} · {occurrence.repetitions}× · responsável{' '}
                    {occurrence.responsavel}
                    {occurrence.recurrenceCount > 0
                      ? ` · reincidência ${occurrence.recurrenceCount}`
                      : ''}
                    {occurrence.simulatedDispatches.length > 0 ? ' · e-mail simulado' : ''}
                  </span>
                  {canManageBroadcast && occurrence.state === 'aberta' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void actOnOccurrence(occurrence, 'ack')}
                    >
                      Reconhecer
                    </Button>
                  )}
                  {canManageBroadcast && occurrence.state !== 'resolvida' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void actOnOccurrence(occurrence, 'resolve')}
                    >
                      Resolver
                    </Button>
                  )}
                </div>
              );
            })}
        </Card>

        {preferences.length > 0 && (
          <Card padding="lg" className="space-y-3">
            <h2 className="text-sm font-semibold text-ink">Preferências de notificação</h2>
            {preferences.map((preference) => (
              <div
                key={preference.channel}
                className="flex flex-wrap items-center gap-3 text-sm text-ink-2"
              >
                <label className="flex items-center gap-2 min-w-48">
                  <input
                    type="checkbox"
                    checked={preference.enabled}
                    onChange={(e) =>
                      void savePreference({ ...preference, enabled: e.target.checked })
                    }
                  />
                  {CHANNEL_LABEL[preference.channel]}
                </label>
                <label className="flex items-center gap-2">
                  Resumo
                  <select
                    value={preference.digest}
                    disabled={!preference.enabled}
                    onChange={(e) =>
                      void savePreference({
                        ...preference,
                        digest: e.target.value as NotificationDigestFrequency,
                      })
                    }
                    className="rounded-lg border border-line bg-surface px-2 py-1 text-xs"
                  >
                    <option value="imediato">Imediato</option>
                    <option value="diario">Diário</option>
                    <option value="semanal">Semanal</option>
                    <option value="desligado">Desligado</option>
                  </select>
                </label>
              </div>
            ))}
          </Card>
        )}

        {loading && (
          <Card padding="lg" className="text-center text-ink-2 text-sm">
            <Loader2 className="w-6 h-6 mx-auto mb-2 animate-spin" /> Carregando…
          </Card>
        )}

        {error && !loading && (
          <Card padding="lg" className="text-center">
            <AlertTriangle className="w-8 h-8 mx-auto mb-3 text-danger-active dark:text-danger" />
            <p className="text-sm text-ink-2 mb-4">{error}</p>
            <Button type="button" variant="outline" onClick={() => void load(onlyUnread, kindFilter, search)}>
              Tentar novamente
            </Button>
          </Card>
        )}

        {!loading && !error && items.length === 0 && (
          <Card padding="lg" className="text-center border-dashed">
            <Bell className="w-12 h-12 mx-auto mb-4 text-ink-2" />
            <h2 className="text-lg font-semibold text-ink mb-1">
              {onlyUnread ? 'Nenhuma notificação não lida' : 'Nenhuma notificação ainda'}
            </h2>
            <p className="text-sm text-ink-2 max-w-md mx-auto">
              Crie automações para ser avisado quando um lead mudar de etapa ou uma atividade for
              concluída.
            </p>
          </Card>
        )}

        <div className="space-y-2">
          {items.map((item) => {
            const { icon: Icon, color } = KIND_STYLE[item.kind] ?? KIND_STYLE.Info;
            const lida = item.readAt != null;
            const isBroadcast = item.userId == null;
            const canDelete = !isBroadcast || canManageBroadcast;
            // Axe nested-interactive (reaceite 01:27): o Card NÃO é mais role="button" —
            // ele contém o botão de remover, e interativo dentro de interativo quebra
            // teclado/leitor de tela. Marcar como lida vira <button> real só no conteúdo;
            // já lida, o conteúdo é texto comum (sem ação morta focável).
            const conteudo = (
              <>
                <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${color}`} />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {!lida && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent.bg}`}
                        role="img"
                        aria-label="não lida"
                      />
                    )}
                    <p className="text-sm font-semibold text-ink truncate">{item.title}</p>
                  </div>
                  {item.body && <p className="text-xs text-ink-2 mt-0.5">{item.body}</p>}
                  <div className="flex items-center gap-2 mt-1 text-[11px] text-ink-2">
                    <span>{relativeTime(item.createdAt)}</span>
                    <span className="uppercase tracking-wide">{item.kind}</span>
                    {item.automation && (
                      <span className="flex items-center gap-1">
                        <Cpu className="w-3 h-3" /> {item.automation.name}
                      </span>
                    )}
                  </div>
                </div>
              </>
            );
            return (
              <Card
                key={item.id}
                padding="sm"
                className={`flex items-start gap-3 transition-colors hover:border-line ${
                  lida ? 'opacity-60' : ''
                }`}
              >
                {lida ? (
                  <div className="flex min-w-0 flex-1 items-start gap-3">{conteudo}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void markRead(item)}
                    aria-label={`Marcar como lida: ${item.title}`}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left"
                  >
                    {conteudo}
                  </button>
                )}

                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void remove(item)}
                    disabled={busyId === item.id}
                    title="Remover"
                    aria-label={`Remover notificação ${item.title}`}
                    className="p-1.5 rounded-lg text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-danger/10 transition-colors shrink-0 disabled:opacity-40"
                  >
                    {busyId === item.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                )}
              </Card>
            );
          })}
        </div>

        {hasMore && !loading && (
          <div className="text-center pt-2">
            <Button type="button" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? 'Carregando…' : 'Carregar mais'}
            </Button>
          </div>
        )}
      </div>

      {confirmDialog}
    </div>
  );
}

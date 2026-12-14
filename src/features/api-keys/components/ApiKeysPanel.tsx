import { AlertTriangle, Copy, Download, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '../../../components/ui/Button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card.js';
import { Input } from '../../../components/ui/Input.js';
import { Skeleton } from '../../../components/ui/Skeleton.js';
import { toast } from '../../../lib/toast.js';
import {
  type ApiKeyActivationStatus,
  type ApiKeyAuditEvent,
  type ApiKeyAuditFilters,
  type ApiKeyListItem,
  apiKeysApi,
} from '../apiKeys.api.js';
import { auditCsvFilename, buildAuditCsv } from '../auditCsv.js';
import { buildKeysCsv, keysCsvFilename } from '../keysCsv.js';
import {
  buildApiKeySummaryText,
  DENIAL_REASON_LABELS,
  summaryTextFilename,
} from '../summaryText.js';

/**
 * Tela ADMIN de chaves de API (Configurações). Consome só os contratos reais
 * /api/api-keys + /activation-status. As travas de ativação são somente
 * exibidas: esta tela não liga nada — kill switch é env do operador e a flag
 * da organização é administrada em Feature Flags. Ativar é decisão separada.
 */

const AUDIT_ACTION_LABELS: Record<string, string> = {
  API_KEY_CREATED: 'Chave criada',
  API_KEY_REVOKED: 'Chave revogada',
  API_KEY_ACCESS_DENIED: 'Acesso negado',
  API_KEY_WRITE: 'Escrita via chave',
};

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('pt-BR') : '—';
}

/**
 * Carimbo da fotografia dos resumos (`generatedAt` do status) em data/hora
 * local. Ausente ou inválido devolve null: a linha some em vez de inventar
 * uma hora que o servidor não declarou.
 */
function formatGeneratedAt(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${date.toLocaleDateString('pt-BR')} às ${time}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRY_WINDOW_MS = 30 * DAY_MS;

/**
 * Linha da chave utilizável mais antiga (`oldestUsableCreatedAt` do
 * scopeSummary). A idade em dias inteiros é calculada a partir do
 * `generatedAt` da mesma fotografia; sem carimbo válido — ou com carimbo
 * anterior à criação — mostra só a data, sem inventar idade. Ausente ou
 * inválida devolve null e a linha some. Só informação: sem tom de alerta
 * nem recomendação de rotação automática.
 */
function formatOldestUsable(
  oldestUsableCreatedAt: string | null | undefined,
  generatedAt: string | null | undefined,
): string | null {
  if (!oldestUsableCreatedAt) return null;
  const createdAt = new Date(oldestUsableCreatedAt);
  if (Number.isNaN(createdAt.getTime())) return null;
  const date = createdAt.toLocaleDateString('pt-BR');
  const generated = generatedAt ? new Date(generatedAt).getTime() : Number.NaN;
  if (Number.isNaN(generated) || generated < createdAt.getTime()) {
    return `Chave utilizável mais antiga criada em ${date}.`;
  }
  const ageDays = Math.floor((generated - createdAt.getTime()) / DAY_MS);
  return `Chave utilizável mais antiga criada em ${date} (${ageDays} ${ageDays === 1 ? 'dia' : 'dias'}).`;
}

/**
 * Classificação de expiração compartilhada entre badge e filtro de estado
 * (janela de 30 dias, mesma do expirationSummary do status). Revogada não
 * entra: o estado dela é "revogada", não expirada/expirando.
 */
function expiryState(key: ApiKeyListItem, now: Date = new Date()): 'expired' | 'expiring' | null {
  if (key.revokedAt || !key.expiresAt) return null;
  const remainingMs = new Date(key.expiresAt).getTime() - now.getTime();
  if (Number.isNaN(remainingMs)) return null;
  if (remainingMs <= 0) return 'expired';
  return remainingMs <= EXPIRY_WINDOW_MS ? 'expiring' : null;
}

/** Badge de expiração da chave. */
function expiryBadge(key: ApiKeyListItem, now: Date = new Date()): string | null {
  const state = expiryState(key, now);
  if (state === 'expired') return 'Expirada';
  if (state !== 'expiring' || !key.expiresAt) return null;
  const days = Math.ceil((new Date(key.expiresAt).getTime() - now.getTime()) / DAY_MS);
  return days === 1 ? 'Expira em 1 dia' : `Expira em ${days} dias`;
}

const STALE_USAGE_WINDOW_MS = 90 * DAY_MS;

/**
 * Sem uso recente, mesma semântica do usageSummary do status: só chave
 * utilizável (não revogada, não expirada, não legada inerte), nunca usada e
 * criada há mais de 90 dias ou com último uso anterior a 90 dias. Chave nova
 * ainda sem uso não entra.
 */
function isStaleUsage(key: ApiKeyListItem, now: Date = new Date()): boolean {
  if (key.revokedAt || key.legacyInert || expiryState(key, now) === 'expired') return false;
  const cutoff = now.getTime() - STALE_USAGE_WINDOW_MS;
  if (key.lastUsedAt) {
    const lastUsedAt = new Date(key.lastUsedAt).getTime();
    return !Number.isNaN(lastUsedAt) && lastUsedAt < cutoff;
  }
  const createdAt = new Date(key.createdAt).getTime();
  return !Number.isNaN(createdAt) && createdAt < cutoff;
}

/**
 * Estado derivado único da chave para o export CSV da lista, mesma semântica
 * dos badges/filtros. Precedência: revogada > legada inerte > expirada >
 * expirando > sem uso recente > ativa.
 */
function keyStateLabel(key: ApiKeyListItem, now: Date = new Date()): string {
  if (key.revokedAt) return 'revogada';
  if (key.legacyInert) return 'legada_inerte';
  const expiry = expiryState(key, now);
  if (expiry === 'expired') return 'expirada';
  if (expiry === 'expiring') return 'expirando';
  if (isStaleUsage(key, now)) return 'sem_uso_recente';
  return 'ativa';
}

type KeyStateFilter = 'all' | 'active' | 'revoked' | 'expired' | 'legacy' | 'expiring' | 'stale';

const KEY_STATE_OPTIONS: { value: KeyStateFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'active', label: 'Ativas' },
  { value: 'revoked', label: 'Revogadas' },
  { value: 'expired', label: 'Expiradas' },
  { value: 'legacy', label: 'Legadas inertes' },
  { value: 'expiring', label: 'Expirando em 30 dias' },
  { value: 'stale', label: 'Sem uso recente' },
];

function matchesKeyState(key: ApiKeyListItem, state: KeyStateFilter, now: Date): boolean {
  switch (state) {
    case 'all':
      return true;
    // Ativa = utilizável: não revogada, não expirada e com escopo válido.
    case 'active':
      return !key.revokedAt && !key.legacyInert && expiryState(key, now) !== 'expired';
    case 'revoked':
      return Boolean(key.revokedAt);
    case 'expired':
      return expiryState(key, now) === 'expired';
    case 'legacy':
      return key.legacyInert;
    case 'expiring':
      return expiryState(key, now) === 'expiring';
    case 'stale':
      return isStaleUsage(key, now);
  }
}

/** Busca local sem acento/caixa sobre nome e escopos da lista já carregada. */
function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchesKeySearch(key: ApiKeyListItem, search: string): boolean {
  const term = normalizeSearch(search);
  if (!term) return true;
  return normalizeSearch(`${key.name} ${key.scopes.join(' ')}`).includes(term);
}

/**
 * Filtro por escopo exato gravado na chave: legada sem escopo não aparece em
 * filtro específico e chave mista só aparece se carrega o escopo exato.
 * Escopo reservado não é opção selecionável (como na criação).
 */
function matchesKeyScope(key: ApiKeyListItem, scope: string): boolean {
  return !scope || key.scopes.includes(scope);
}

/**
 * Destaque do termo buscado com <mark>, casando sem acento/caixa como a
 * busca, mas preservando o texto original (acentos e caixa intactos).
 * O <mark> envolve o próprio texto, sem duplicá-lo: a leitura assistiva
 * percorre o nome/escopo uma única vez, sem aria-label paralelo.
 * Termo vazio ou só espaços não destaca nada.
 */
function highlightSearch(text: string, search: string): ReactNode {
  const term = normalizeSearch(search);
  if (!term) return text;

  // Texto normalizado com mapa de volta aos índices do original.
  let normalized = '';
  const ranges: { start: number; end: number }[] = [];
  for (let i = 0; i < text.length; ) {
    const char = String.fromCodePoint(text.codePointAt(i) as number);
    const folded = char
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (folded.length === 0 && ranges.length > 0) {
      // Marca combinante solta: pertence ao caractere anterior.
      ranges[ranges.length - 1].end = i + char.length;
    }
    for (let j = 0; j < folded.length; j += 1) {
      normalized += folded[j];
      ranges.push({ start: i, end: i + char.length });
    }
    i += char.length;
  }

  const matches: { start: number; end: number }[] = [];
  for (
    let at = normalized.indexOf(term);
    at !== -1;
    at = normalized.indexOf(term, at + term.length)
  ) {
    const start = ranges[at].start;
    const end = ranges[at + term.length - 1].end;
    const previous = matches[matches.length - 1];
    if (previous && start < previous.end) {
      previous.end = Math.max(previous.end, end);
    } else {
      matches.push({ start, end });
    }
  }
  if (matches.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    if (match.start > cursor) parts.push(text.slice(cursor, match.start));
    parts.push(<mark key={index}>{text.slice(match.start, match.end)}</mark>);
    cursor = match.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

type KeySort = 'server' | 'name' | 'created' | 'expires' | 'lastUsed';

const KEY_SORT_OPTIONS: { value: KeySort; label: string }[] = [
  { value: 'server', label: 'Padrão do servidor' },
  { value: 'name', label: 'Nome A–Z' },
  { value: 'created', label: 'Criação mais recente' },
  { value: 'expires', label: 'Expiração mais próxima' },
  { value: 'lastUsed', label: 'Último uso mais recente' },
];

/** Desempate estável de toda ordenação: nome (pt-BR) e depois id. */
function compareKeyTieBreak(a: ApiKeyListItem, b: ApiKeyListItem): number {
  return a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id);
}

/** Timestamp válido ou null: sem data/inválida não finge data, vai por último. */
function keyTimestamp(value: string | null): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function compareKeyDates(
  a: ApiKeyListItem,
  b: ApiKeyListItem,
  field: 'createdAt' | 'expiresAt' | 'lastUsedAt',
  direction: 'asc' | 'desc',
): number {
  const timeA = keyTimestamp(a[field]);
  const timeB = keyTimestamp(b[field]);
  if (timeA === null && timeB === null) return compareKeyTieBreak(a, b);
  if (timeA === null) return 1;
  if (timeB === null) return -1;
  const diff = direction === 'asc' ? timeA - timeB : timeB - timeA;
  return diff || compareKeyTieBreak(a, b);
}

/** Ordena cópia da lista filtrada; o array original nunca é mutado. */
function sortKeys(keys: ApiKeyListItem[], sort: KeySort): ApiKeyListItem[] {
  if (sort === 'server') return keys;
  const copy = [...keys];
  switch (sort) {
    case 'name':
      return copy.sort(compareKeyTieBreak);
    case 'created':
      return copy.sort((a, b) => compareKeyDates(a, b, 'createdAt', 'desc'));
    case 'expires':
      return copy.sort((a, b) => compareKeyDates(a, b, 'expiresAt', 'asc'));
    case 'lastUsed':
      return copy.sort((a, b) => compareKeyDates(a, b, 'lastUsedAt', 'desc'));
  }
}

function LockState({ label, enabled }: { label: string; enabled: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 p-3 rounded-card border border-line bg-surface-2">
      <span className="text-sm text-ink">{label}</span>
      <span
        className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${
          enabled
            ? 'text-brand-ink dark:text-brand bg-brand/10'
            : 'text-ink-2 bg-surface border border-line'
        }`}
      >
        {enabled ? 'Ligada' : 'Desligada'}
      </span>
    </div>
  );
}

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeyListItem[]>([]);
  const [status, setStatus] = useState<ApiKeyActivationStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Atualização manual: recarrega sem apagar os dados bons já exibidos.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const [name, setName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [expiresInDays, setExpiresInDays] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  // Erros de validação do formulário de criação (só após tentar criar):
  // anunciados na região viva e exibidos junto ao campo; corrigir o
  // campo limpa só o erro dele.
  const [createErrors, setCreateErrors] = useState<{
    name?: string;
    expires?: string;
    scopes?: string;
  }>({});
  const createNameRef = useRef<HTMLInputElement | null>(null);
  const createExpiresRef = useRef<HTMLInputElement | null>(null);
  const firstScopeRef = useRef<HTMLInputElement | null>(null);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<ApiKeyAuditEvent[]>([]);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditFilters, setAuditFilters] = useState<ApiKeyAuditFilters>({});
  // Busca/filtro só em memória sobre a lista carregada; nada persiste.
  const [keySearch, setKeySearch] = useState('');
  const [keyStateFilter, setKeyStateFilter] = useState<KeyStateFilter>('all');
  const [keyScopeFilter, setKeyScopeFilter] = useState('');
  const [keySort, setKeySort] = useState<KeySort>('server');
  // Feedback de "Copiar ID": só o id (nunca segredo/hash), temporário.
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copyIdError, setCopyIdError] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Feedback de "Copiar resumo": só contagens/datas, temporário como o ID.
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copySummaryError, setCopySummaryError] = useState(false);
  const copiedSummaryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const auditSectionRef = useRef<HTMLElement | null>(null);
  const auditHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const auditActionFilterRef = useRef<HTMLSelectElement | null>(null);
  // Só o anúncio do filtro de auditoria mais recente vale: respostas fora
  // de ordem de trocas rápidas não sobrescrevem o anúncio vigente.
  const auditFilterAnnouncementRef = useRef(0);
  const keysSectionRef = useRef<HTMLElement | null>(null);
  const keysHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const keySearchRef = useRef<HTMLInputElement | null>(null);
  const keyStateFilterRef = useRef<HTMLSelectElement | null>(null);
  const keyScopeFilterRef = useRef<HTMLSelectElement | null>(null);
  const keySortRef = useRef<HTMLSelectElement | null>(null);
  // Foco após remover chip: o botão removido sai do DOM e o foco cairia no
  // body. Guardamos o alvo (próximo chip, Limpar todos ou busca) e focamos
  // no render seguinte, valendo para teclado e mouse.
  const chipButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const clearAllFiltersRef = useRef<HTMLButtonElement | null>(null);
  const pendingChipFocusRef = useRef<string | null>(null);
  // Foco ao cancelar a confirmação de revogação: os botões Confirmar/
  // Cancelar saem do DOM e o foco cairia no body; volta ao botão Revogar
  // da mesma chave no render seguinte.
  const revokeButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingRevokeFocusRef = useRef<string | null>(null);
  // Anúncio sr-only do painel: filtros (aplicar por atalho ou remover por
  // chip, parciais ou Limpar todos), resultado do Atualizar (sucesso com
  // contagens/hora ou falha), cópias de ID/resumo (sucesso ou falha, sem
  // o valor copiado), exportações CSV/txt (só a contagem exportada, sem
  // segredo/PII), criar/revogar chave, cancelar a confirmação de
  // revogação e fechar o aviso da chave recém-criada (sucesso, falha,
  // cancelamento ou fechamento, só o nome exibido quando há — nunca a
  // chave bruta, id ou hash), filtros da auditoria
  // (aplicar ação/chave ou limpar: só o rótulo da ação, "chave
  // selecionada" sem nome/id e a contagem carregada), paginação da
  // auditoria (carregar mais: só o total carregado, sem PII) e controles
  // diretos da lista (busca com debounce, estado, escopo e ordenação:
  // só o rótulo aplicado e N de M chaves, sem o termo buscado nem
  // segredo) e validação do formulário de criação (nome, expiração e
  // escopos: só o que falta/corrigir, sem o valor digitado). aria-live
  // polite, sem role=status/alert para não duplicar os textos visíveis.
  // A sequência
  // força novo nó a cada anúncio, mesmo se o texto repetir, para o
  // leitor de tela reanunciar.
  const [panelAnnouncement, setPanelAnnouncement] = useState<{
    seq: number;
    text: string;
  } | null>(null);
  const announcePanel = useCallback((text: string) => {
    setPanelAnnouncement((previous) => ({ seq: (previous?.seq ?? 0) + 1, text }));
  }, []);
  // Busca anuncia com debounce: digitar não vira uma rajada de anúncios
  // por tecla; só o resultado assentado (600 ms) é anunciado. Qualquer
  // outra ação de filtro cancela o anúncio pendente, que ficaria velho.
  const searchAnnouncementTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSearchAnnouncement = useCallback(() => {
    if (searchAnnouncementTimer.current) clearTimeout(searchAnnouncementTimer.current);
    searchAnnouncementTimer.current = null;
  }, []);
  const countVisibleKeys = (search: string, state: KeyStateFilter, scope: string) =>
    keys.filter(
      (key) =>
        matchesKeySearch(key, search) &&
        matchesKeyState(key, state, new Date()) &&
        matchesKeyScope(key, scope),
    ).length;
  // Controles diretos da lista anunciam na região viva única, só com o
  // rótulo aplicado e N de M chaves (busca/estado/escopo vigentes); o
  // termo buscado nunca entra no anúncio (pode ser um segredo colado).
  const handleKeySearchChange = (value: string) => {
    setKeySearch(value);
    cancelSearchAnnouncement();
    const visibleCount = countVisibleKeys(value, keyStateFilter, keyScopeFilter);
    searchAnnouncementTimer.current = setTimeout(() => {
      searchAnnouncementTimer.current = null;
      announcePanel(
        value.trim().length === 0
          ? `Busca limpa na lista: ${visibleCount} de ${keys.length} chaves.`
          : `Busca aplicada na lista: ${visibleCount} de ${keys.length} chaves.`,
      );
    }, 600);
  };
  const handleKeyStateChange = (state: KeyStateFilter) => {
    cancelSearchAnnouncement();
    setKeyStateFilter(state);
    const stateLabel = KEY_STATE_OPTIONS.find((option) => option.value === state)?.label ?? state;
    announcePanel(
      `Filtro aplicado na lista: Estado: ${stateLabel}. ${countVisibleKeys(keySearch, state, keyScopeFilter)} de ${keys.length} chaves.`,
    );
  };
  const handleKeyScopeChange = (scope: string) => {
    cancelSearchAnnouncement();
    setKeyScopeFilter(scope);
    announcePanel(
      `Filtro aplicado na lista: Escopo: ${scope === '' ? 'todos os escopos' : scope}. ${countVisibleKeys(keySearch, keyStateFilter, scope)} de ${keys.length} chaves.`,
    );
  };
  const handleKeySortChange = (sort: KeySort) => {
    cancelSearchAnnouncement();
    setKeySort(sort);
    const sortLabel = KEY_SORT_OPTIONS.find((option) => option.value === sort)?.label ?? sort;
    announcePanel(
      `Ordenação aplicada na lista: ${sortLabel}. ${countVisibleKeys(keySearch, keyStateFilter, keyScopeFilter)} de ${keys.length} chaves.`,
    );
  };

  useEffect(() => {
    const target = pendingChipFocusRef.current;
    if (!target) return;
    pendingChipFocusRef.current = null;
    if (target === 'search') keySearchRef.current?.focus();
    else if (target === 'state-select') keyStateFilterRef.current?.focus();
    else if (target === 'scope-select') keyScopeFilterRef.current?.focus();
    else if (target === 'sort-select') keySortRef.current?.focus();
    else if (target === 'clear-all') clearAllFiltersRef.current?.focus();
    else chipButtonRefs.current.get(target)?.focus();
  });

  useEffect(() => {
    const target = pendingRevokeFocusRef.current;
    if (!target) return;
    pendingRevokeFocusRef.current = null;
    revokeButtonRefs.current.get(target)?.focus();
  });

  /**
   * Atalho da busca escopado ao painel: Ctrl/Cmd+Shift+K com foco dentro do
   * painel foca "Buscar chave". Ctrl/Cmd+K puro é da Command Palette global
   * e não é interceptado; fora do painel o handler nem dispara. Sem campo
   * de busca renderizado (nenhuma chave), nada é engolido.
   */
  const handlePanelKeyDownCapture = (event: KeyboardEvent) => {
    const isSearchShortcut =
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'k';
    if (!isSearchShortcut || !keySearchRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    keySearchRef.current.focus();
    keySearchRef.current.select();
  };

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      if (copiedSummaryTimer.current) clearTimeout(copiedSummaryTimer.current);
      if (searchAnnouncementTimer.current) clearTimeout(searchAnnouncementTimer.current);
    },
    [],
  );

  // Auditoria carrega à parte: falha nela não derruba a gestão de chaves.
  const loadAudit = useCallback(async (offset: number, filters: ApiKeyAuditFilters = {}) => {
    setIsLoadingAudit(true);
    setAuditError(null);
    try {
      const page = await apiKeysApi.auditEvents(offset, 20, filters);
      setAuditEvents((current) => (offset === 0 ? page.events : [...current, ...page.events]));
      setAuditHasMore(page.pagination.hasMore);
      return page;
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Não foi possível carregar a auditoria.');
      return null;
    } finally {
      setIsLoadingAudit(false);
    }
  }, []);

  // Download local de arquivo gerado no navegador; nada sai para servidor.
  const downloadLocal = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = (content: string, filename: string) =>
    downloadLocal(content, filename, 'text/csv;charset=utf-8');

  // Export local só dos eventos carregados na tela (filtro vigente incluído);
  // não é export completo do servidor.
  const handleExportAuditCsv = () => {
    downloadCsv(buildAuditCsv(auditEvents), auditCsvFilename(new Date()));
    // Anúncio só com a contagem carregada; sem conteúdo do CSV nem PII.
    announcePanel(`CSV da auditoria exportado com ${auditEvents.length} evento(s) carregado(s).`);
  };

  // Busca lista + status e só substitui os dados quando as duas respondem:
  // falha não apaga a fotografia boa já exibida.
  const fetchPanel = useCallback(async () => {
    const [list, activation] = await Promise.all([
      apiKeysApi.list(),
      apiKeysApi.activationStatus(),
    ]);
    setKeys(list.keys);
    setStatus(activation.activation);
    // Fotografia nova: feedback do resumo anterior não vale para esta.
    setCopiedSummary(false);
    setCopySummaryError(false);
    return { list, activation: activation.activation };
  }, []);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await fetchPanel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar as chaves de API.');
    } finally {
      setIsLoading(false);
    }
  }, [fetchPanel]);

  /**
   * Atualizar manual (sem polling): recarrega status, lista e auditoria
   * preservando busca/estado/escopo/ordenação e os filtros de auditoria
   * vigentes. A paginação da auditoria volta à primeira página do filtro
   * vigente (eventos além dela são recarregados com "Carregar mais").
   * Durante a carga os dados bons continuam na tela; erro vira aviso com
   * retry sem perder filtros; clique repetido durante a carga é ignorado.
   */
  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      const [{ list, activation }, auditPage] = await Promise.all([
        fetchPanel(),
        loadAudit(0, auditFilters),
      ]);
      // Anúncio com a fotografia nova (não o estado anterior): hora do
      // generatedAt quando válida, contagens e auditoria recarregada.
      const label = formatGeneratedAt(activation.generatedAt);
      const total =
        activation.legacySummary.total > 0 ? activation.legacySummary.total : list.keys.length;
      const usable = activation.scopeSummary.usableKeys;
      const auditCount = auditPage?.events.length ?? 0;
      const auditText = auditPage
        ? `${auditCount} ${auditCount === 1 ? 'evento' : 'eventos'} de auditoria ${auditCount === 1 ? 'carregado' : 'carregados'}.`
        : 'A auditoria não pôde ser recarregada; os eventos anteriores foram mantidos.';
      announcePanel(
        `Painel atualizado${label ? ` em ${label}` : ''}. ${total} ${total === 1 ? 'chave' : 'chaves'} no total, ${usable} ${usable === 1 ? 'utilizável' : 'utilizáveis'}. ${auditText}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível atualizar o painel.';
      setRefreshError(message);
      announcePanel(
        `A atualização falhou: ${message} Os dados exibidos e os filtros foram preservados.`,
      );
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, [announcePanel, auditFilters, fetchPanel, loadAudit]);

  useEffect(() => {
    void load();
    void loadAudit(0);
  }, [load, loadAudit]);

  const toggleScope = (scope: string) => {
    setCreateErrors((current) => ({ ...current, scopes: undefined }));
    setSelectedScopes((current) =>
      current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope],
    );
  };

  const handleCreate = async () => {
    const keyName = name.trim();
    const days = expiresInDays.trim() ? Number(expiresInDays) : null;
    // Mesmas regras de antes (nome, pelo menos um escopo e expiração
    // vazia ou inteira de 1 a 3650 dias, como o backend valida): o que
    // muda é só o retorno — anúncio na região viva, erro junto ao campo
    // e foco no primeiro campo inválido, sem chamar a API.
    const errors: typeof createErrors = {};
    if (!keyName) errors.name = 'Informe um nome para a chave.';
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) {
      errors.expires =
        'A expiração deve ser um número inteiro de dias entre 1 e 3650, ou ficar vazia.';
    }
    if (selectedScopes.length === 0) errors.scopes = 'Selecione pelo menos um escopo.';
    if (Object.keys(errors).length > 0) {
      setCreateErrors(errors);
      announcePanel(`Não foi possível criar a chave. ${Object.values(errors).join(' ')}`);
      if (errors.name) createNameRef.current?.focus();
      else if (errors.expires) createExpiresRef.current?.focus();
      else firstScopeRef.current?.focus();
      return;
    }
    setCreateErrors({});
    setIsCreating(true);
    try {
      const created = await apiKeysApi.create({
        name: keyName,
        scopes: selectedScopes,
        expiresInDays: days,
      });
      // Chave bruta só existe nesta resposta: fica só em memória do estado,
      // nunca em storage/log, e some ao fechar o aviso.
      setCreatedRawKey(created.rawKey);
      setName('');
      setSelectedScopes([]);
      setExpiresInDays('');
      // Anúncio sem segredo: só o nome exibido; a chave bruta fica no
      // aviso visível, fora da região viva.
      announcePanel(
        `Chave ${created.key.name} criada. A chave bruta é exibida uma única vez; copie e guarde agora.`,
      );
      await load();
      await loadAudit(0, auditFilters);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível criar a chave.';
      announcePanel(`Não foi possível criar a chave ${keyName}: ${message}`);
      toast.error(message);
    } finally {
      setIsCreating(false);
    }
  };

  const cancelRevoke = (key: ApiKeyListItem) => {
    setConfirmRevokeId(null);
    // Anúncio sem segredo: só o nome exibido; nada foi revogado.
    announcePanel(`Revogação da chave ${key.name} cancelada. A chave não foi revogada.`);
    pendingRevokeFocusRef.current = key.id;
  };

  const handleRevoke = async (id: string) => {
    // Nome exibido capturado antes do recarregar (a lista pode mudar).
    const keyName = keys.find((key) => key.id === id)?.name ?? 'selecionada';
    setRevokingId(id);
    try {
      await apiKeysApi.revoke(id);
      setConfirmRevokeId(null);
      announcePanel(`Chave ${keyName} revogada.`);
      await load();
      await loadAudit(0, auditFilters);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível revogar a chave.';
      announcePanel(`Não foi possível revogar a chave ${keyName}: ${message}`);
      toast.error(message);
    } finally {
      setRevokingId(null);
    }
  };

  const copyKeyId = async (key: ApiKeyListItem) => {
    setCopyIdError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard indisponível');
      await navigator.clipboard.writeText(key.id);
      setCopiedKeyId(key.id);
      // Anúncio sem o valor copiado: só o nome exibido da chave.
      announcePanel(`ID da chave ${key.name} copiado.`);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedKeyId(null), 2500);
    } catch {
      // Sem sucesso simulado: clipboard indisponível/negado vira erro visível.
      setCopiedKeyId(null);
      setCopyIdError(key.id);
      announcePanel(`Não foi possível copiar o ID da chave ${key.name}. Copie manualmente.`);
      toast.error('Não foi possível copiar o ID. Copie manualmente.');
    }
  };

  /**
   * Copiar resumo: texto puro local dos summaries exibidos, só
   * contagens/datas — nunca nome, id, segredo, hash ou PII. O botão só
   * existe com status carregado (seção de ativação), então sem fotografia
   * não há o que copiar.
   */
  const copySummary = async () => {
    if (!status) return;
    setCopySummaryError(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard indisponível');
      await navigator.clipboard.writeText(buildApiKeySummaryText(status));
      setCopiedSummary(true);
      announcePanel('Resumo do painel copiado.');
      if (copiedSummaryTimer.current) clearTimeout(copiedSummaryTimer.current);
      copiedSummaryTimer.current = setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      // Sem sucesso simulado: clipboard indisponível/negado vira erro visível.
      setCopiedSummary(false);
      setCopySummaryError(true);
      announcePanel('Não foi possível copiar o resumo do painel. Copie manualmente.');
      toast.error('Não foi possível copiar o resumo. Copie manualmente.');
    }
  };

  /**
   * Baixar resumo .txt: mesmo texto exato do Copiar resumo, gerado local.
   * O botão só existe com status carregado (seção de ativação), então sem
   * fotografia não há o que baixar. Nunca nome, id, segredo ou PII.
   */
  const downloadSummaryTxt = () => {
    if (!status) return;
    downloadLocal(
      buildApiKeySummaryText(status),
      summaryTextFilename(new Date()),
      'text/plain;charset=utf-8',
    );
    // Anúncio só com a contagem total já exibida; sem o texto baixado.
    const total = status.legacySummary?.total;
    announcePanel(
      typeof total === 'number' && Number.isFinite(total)
        ? `Resumo do painel baixado em arquivo .txt com ${total} chave(s) no total.`
        : 'Resumo do painel baixado em arquivo .txt.',
    );
  };

  const copyRawKey = async () => {
    if (!createdRawKey) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard indisponível');
      await navigator.clipboard.writeText(createdRawKey);
      // Anúncio sem o segredo: a chave bruta nunca entra na região viva.
      announcePanel('Chave recém-criada copiada. Guarde-a agora; ela não será mostrada novamente.');
      toast.success('Chave copiada.');
    } catch {
      // Sem sucesso simulado: clipboard indisponível/negado vira erro
      // visível e anúncio, sem expor a chave bruta.
      announcePanel('Não foi possível copiar a chave recém-criada. Copie manualmente agora.');
      toast.error('Não foi possível copiar. Copie manualmente agora.');
    }
  };

  const closeCreatedRawKey = () => {
    // Fechar apaga a chave bruta da memória do estado; o anúncio não a
    // carrega (nem id/hash). Como o aviso sai do DOM, o foco volta ao
    // campo Nome de "Nova chave", nunca ao body.
    setCreatedRawKey(null);
    announcePanel('Aviso da chave recém-criada fechado. A chave não será mostrada novamente.');
    createNameRef.current?.focus();
  };

  /**
   * Aplicar filtro reinicia a paginação; "carregar mais" segue no filtro.
   * O resultado é anunciado na região viva única com a contagem da página
   * carregada — sem nome/id da chave, ator, rota ou conteúdo dos eventos.
   * Falha não anuncia contagem: o aviso visível role="alert" já comunica
   * o erro, sem duplicar o canal.
   */
  const applyAuditFilters = (filters: ApiKeyAuditFilters) => {
    setAuditFilters(filters);
    const request = ++auditFilterAnnouncementRef.current;
    void loadAudit(0, filters).then((page) => {
      if (!page || request !== auditFilterAnnouncementRef.current) return;
      const parts = [
        filters.action ? `Ação: ${AUDIT_ACTION_LABELS[filters.action] ?? filters.action}` : null,
        filters.apiKeyId ? 'chave selecionada' : null,
      ].filter(Boolean);
      const count = `${page.events.length} evento(s) carregado(s).`;
      announcePanel(
        parts.length > 0
          ? `Filtro aplicado na auditoria: ${parts.join('; ')}. ${count}`
          : `Filtros da auditoria removidos. ${count}`,
      );
    });
  };
  /**
   * "Carregar mais" anexa a próxima página no filtro vigente e anuncia só
   * o total carregado — sem nome/id da chave, ator, rota ou conteúdo dos
   * eventos. Falha não anuncia contagem nem sucesso simulado: o aviso
   * visível role="alert" comunica o erro, sem duplicar o canal. Quando a
   * última página faz o botão sumir, o foco vai ao título da seção para
   * não cair no body.
   */
  const handleLoadMoreAudit = () => {
    const offset = auditEvents.length;
    void loadAudit(offset, auditFilters).then((page) => {
      if (!page) return;
      const total = offset + page.events.length;
      const end = page.pagination.hasMore ? '' : ' Não há mais eventos para o filtro vigente.';
      announcePanel(
        page.events.length > 0
          ? `Mais eventos de auditoria carregados. ${total} evento(s) carregado(s) no total.${end}`
          : `Nenhum evento adicional de auditoria carregado. ${total} evento(s) carregado(s) no total.${end}`,
      );
      if (!page.pagination.hasMore) {
        auditHeadingRef.current?.focus({ preventScroll: true });
      }
    });
  };
  const auditFiltered = Boolean(auditFilters.action || auditFilters.apiKeyId);
  // Atalho já aplicado: só a ação do aviso, sem filtro de chave.
  const auditActionFilterActive = (action: string) =>
    auditFilters.action === action && !auditFilters.apiKeyId;
  const deniedAuditFilterActive = auditActionFilterActive('API_KEY_ACCESS_DENIED');
  const writeAuditFilterActive = auditActionFilterActive('API_KEY_WRITE');
  const createdAuditFilterActive = auditActionFilterActive('API_KEY_CREATED');
  const revokedAuditFilterActive = auditActionFilterActive('API_KEY_REVOKED');

  /**
   * Atalho dos avisos (negações/escritas/ciclo): filtra a auditoria pela ação
   * limpando o filtro de chave (mostra todos os eventos do aviso),
   * reinicia a paginação e leva foco/rolagem à seção. Se o filtro já
   * estiver aplicado, não refaz a requisição.
   */
  const showActionInAudit = (action: string) => {
    if (!auditActionFilterActive(action)) {
      // applyAuditFilters anuncia o resultado com a contagem carregada.
      applyAuditFilters({ action });
    } else {
      announcePanel(
        `Filtro aplicado na auditoria: Ação: ${AUDIT_ACTION_LABELS[action] ?? action}. ${auditEvents.length} evento(s) carregado(s).`,
      );
    }
    auditSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    // Não rouba o foco se ele já estiver dentro da seção de auditoria.
    if (!auditSectionRef.current?.contains(document.activeElement)) {
      auditHeadingRef.current?.focus({ preventScroll: true });
    }
  };

  const activeListFilterActive = keyStateFilter === 'active';
  const revokedListFilterActive = keyStateFilter === 'revoked';
  const legacyListFilterActive = keyStateFilter === 'legacy';
  const expiringListFilterActive = keyStateFilter === 'expiring';
  const expiredListFilterActive = keyStateFilter === 'expired';
  const staleListFilterActive = keyStateFilter === 'stale';

  /**
   * Atalho dos avisos para a lista (ativas/revogadas/legadas/expirando/expiradas/sem uso): aplica
   * o Estado correspondente preservando busca, escopo e ordenação
   * vigentes, e leva foco/rolagem à seção da lista. Se o filtro já
   * estiver aplicado, o botão some e o aviso declara o estado (sem
   * reaplicar nada).
   */
  const showStateInList = (state: KeyStateFilter) => {
    cancelSearchAnnouncement();
    setKeyStateFilter(state);
    // Resultado com busca/escopo vigentes (ordenação não muda a contagem).
    const visibleCount = keys.filter(
      (key) =>
        matchesKeySearch(key, keySearch) &&
        matchesKeyState(key, state, new Date()) &&
        matchesKeyScope(key, keyScopeFilter),
    ).length;
    const stateLabel = KEY_STATE_OPTIONS.find((option) => option.value === state)?.label ?? state;
    announcePanel(
      `Filtro aplicado na lista: Estado: ${stateLabel}. ${visibleCount} de ${keys.length} chaves.`,
    );
    keysSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    // Não rouba o foco se ele já estiver dentro da seção da lista.
    if (!keysSectionRef.current?.contains(document.activeElement)) {
      keysHeadingRef.current?.focus({ preventScroll: true });
    }
  };

  const generatedAtLabel = formatGeneratedAt(status?.generatedAt);
  const legacyInert = status?.legacySummary.legacyInert ?? 0;
  const revokedKeys =
    typeof status?.legacySummary.revoked === 'number' &&
    Number.isFinite(status.legacySummary.revoked) &&
    status.legacySummary.revoked > 0
      ? status.legacySummary.revoked
      : 0;
  // Total da organização já exposto em legacySummary.total (mesma listagem
  // org-isolada do status); nenhum campo novo nem consulta nova.
  const totalKeys =
    typeof status?.legacySummary.total === 'number' &&
    Number.isFinite(status.legacySummary.total) &&
    status.legacySummary.total > 0
      ? status.legacySummary.total
      : 0;
  const expiration = status?.expirationSummary;
  const expiringSoon = expiration?.expiringSoon ?? 0;
  const expired = expiration?.expired ?? 0;
  const usage = status?.usageSummary;
  const neverUsed = usage?.neverUsed ?? 0;
  const staleUsage = usage?.stale ?? 0;
  const denied = status?.deniedSummary;
  const deniedTotal = denied?.total ?? 0;
  const deniedBreakdown = Object.entries(denied?.byReason ?? {})
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${count} por ${DENIAL_REASON_LABELS[reason] ?? reason}`)
    .join(', ');
  const writes = status?.writeSummary;
  const writesTotal = writes?.total ?? 0;
  const writesBreakdown = Object.entries(writes?.byScope ?? {})
    .filter(([, count]) => count > 0)
    .map(([scope, count]) => `${count} ${scope === 'other' ? 'outro escopo' : scope}`)
    .join(', ');
  const lifecycle = status?.lifecycleSummary;
  const lifecycleCreated = lifecycle?.created ?? 0;
  const lifecycleRevoked = lifecycle?.revoked ?? 0;
  const scopeSummary = status?.scopeSummary;
  const usableKeys = scopeSummary?.usableKeys ?? 0;
  const oldestUsableLabel = formatOldestUsable(
    scopeSummary?.oldestUsableCreatedAt,
    status?.generatedAt,
  );
  // Só escopos com contagem, na ordem do catálogo concedível do status.
  const usableByScope = (status?.scopes.grantable ?? [])
    .map((scope) => [scope, scopeSummary?.byScope[scope] ?? 0] as const)
    .filter(([, count]) => count > 0)
    .map(([scope, count]) => `${scope} ${count}`)
    .join(', ');
  // Botão clicável mesmo com formulário inválido: tentar criar anuncia
  // o que falta e foca o campo (botão desabilitado não explica nada).
  const canCreate = !isCreating;
  const keyListFiltered =
    keySearch.trim().length > 0 || keyStateFilter !== 'all' || keyScopeFilter !== '';
  // Qualquer filtro ou a ordenação fora do padrão: habilita o reset geral.
  const keyListCustomized = keyListFiltered || keySort !== 'server';
  const activeKeyFilterCount =
    (keySearch.trim().length > 0 ? 1 : 0) +
    (keyStateFilter !== 'all' ? 1 : 0) +
    (keyScopeFilter !== '' ? 1 : 0) +
    (keySort !== 'server' ? 1 : 0);
  // Chips removíveis: um por campo fora do padrão; remover volta só aquele
  // campo ao padrão e preserva os demais (Limpar todos segue o reset geral).
  const activeFilterChips: { id: string; label: string; ariaLabel: string; clear: () => void }[] = [
    ...(keySearch.trim().length > 0
      ? [
          {
            id: 'search',
            label: `Busca: ${keySearch.trim()}`,
            ariaLabel: `Remover filtro de busca "${keySearch.trim()}"`,
            clear: () => setKeySearch(''),
          },
        ]
      : []),
    ...(keyStateFilter !== 'all'
      ? [
          {
            id: 'state',
            label: `Estado: ${KEY_STATE_OPTIONS.find((option) => option.value === keyStateFilter)?.label ?? keyStateFilter}`,
            ariaLabel: `Remover filtro de estado ${KEY_STATE_OPTIONS.find((option) => option.value === keyStateFilter)?.label ?? keyStateFilter}`,
            clear: () => setKeyStateFilter('all'),
          },
        ]
      : []),
    ...(keyScopeFilter !== ''
      ? [
          {
            id: 'scope',
            label: `Escopo: ${keyScopeFilter}`,
            ariaLabel: `Remover filtro de escopo ${keyScopeFilter}`,
            clear: () => setKeyScopeFilter(''),
          },
        ]
      : []),
    ...(keySort !== 'server'
      ? [
          {
            id: 'sort',
            label: `Ordenação: ${KEY_SORT_OPTIONS.find((option) => option.value === keySort)?.label ?? keySort}`,
            ariaLabel: `Remover filtro de ordenação ${KEY_SORT_OPTIONS.find((option) => option.value === keySort)?.label ?? keySort}`,
            clear: () => setKeySort('server'),
          },
        ]
      : []),
  ];
  // Remover chip: foco vai ao próximo chip; sem próximo, ao Limpar todos
  // (ainda visível enquanto restar filtro); removendo o último, à busca.
  const handleRemoveFilterChip = (index: number) => {
    cancelSearchAnnouncement();
    const removedChip = activeFilterChips[index];
    if (!removedChip) return;
    const nextChip = activeFilterChips[index + 1];
    pendingChipFocusRef.current = nextChip
      ? nextChip.id
      : activeFilterChips.length > 1
        ? 'clear-all'
        : 'search';
    const remaining = activeFilterChips.length - 1;
    announcePanel(
      `Filtro removido: ${removedChip.label}. Filtros restantes: ${remaining === 0 ? 'nenhum' : remaining}.`,
    );
    removedChip.clear();
  };
  // Limpar todos: anuncia na mesma região viva dos chips e foca a busca,
  // pois o próprio botão some do DOM e o foco cairia no body.
  const handleClearAllFilters = () => {
    cancelSearchAnnouncement();
    pendingChipFocusRef.current = 'search';
    announcePanel('Todos os filtros foram removidos. Filtros restantes: nenhum.');
    setKeySearch('');
    setKeyStateFilter('all');
    setKeyScopeFilter('');
    setKeySort('server');
  };
  // Botões parciais (Limpar estado/escopo/ordenação): anunciam na mesma
  // região viva dos chips e focam o controle limpo, pois o botão some do
  // DOM e o foco cairia no body.
  const handleClearPartialFilter = (chipId: string, focusTarget: string) => {
    cancelSearchAnnouncement();
    const chip = activeFilterChips.find((candidate) => candidate.id === chipId);
    if (!chip) return;
    pendingChipFocusRef.current = focusTarget;
    const remaining = activeKeyFilterCount - 1;
    announcePanel(
      `Filtro removido: ${chip.label}. Filtros restantes: ${remaining === 0 ? 'nenhum' : remaining}.`,
    );
    chip.clear();
  };
  // Limpar busca: reseta busca/estado/escopo mantendo a ordenação; anuncia
  // na mesma região e foca a busca (o botão some junto).
  const handleClearSearchFilters = () => {
    cancelSearchAnnouncement();
    pendingChipFocusRef.current = 'search';
    const removed =
      (keySearch.trim().length > 0 ? 1 : 0) +
      (keyStateFilter !== 'all' ? 1 : 0) +
      (keyScopeFilter !== '' ? 1 : 0);
    const remaining = activeKeyFilterCount - removed;
    announcePanel(
      `Busca, estado e escopo voltaram ao padrão. Filtros restantes: ${remaining === 0 ? 'nenhum' : remaining}.`,
    );
    setKeySearch('');
    setKeyStateFilter('all');
    setKeyScopeFilter('');
  };
  const visibleKeys = sortKeys(
    keys.filter(
      (key) =>
        matchesKeySearch(key, keySearch) &&
        matchesKeyState(key, keyStateFilter, new Date()) &&
        matchesKeyScope(key, keyScopeFilter),
    ),
    keySort,
  );

  // Export local só das chaves visíveis (busca/estado/escopo/ordenação
  // vigentes), sem segredo/hash; não é export completo do servidor.
  const handleExportKeysCsv = () => {
    downloadCsv(
      buildKeysCsv(visibleKeys, (key) => keyStateLabel(key)),
      keysCsvFilename(new Date()),
    );
    // Anúncio só com a contagem visível; sem nome, id ou segredo.
    announcePanel(`CSV da lista exportado com ${visibleKeys.length} chave(s) visível(is).`);
  };

  return (
    <Card onKeyDownCapture={handlePanelKeyDownCapture}>
      <CardHeader>
        <CardTitle className="text-title-amber">Chaves de API</CardTitle>
        <CardDescription>
          Chaves com escopos explícitos para integrações máquina-a-máquina. Sem curinga: cada chave
          só acessa os escopos concedidos, sempre dentro desta organização.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {isLoading && (
          <div className="space-y-2" role="status" aria-label="Carregando chaves de API">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        )}

        {!isLoading && error && (
          <div role="alert" className="p-4 rounded-card border border-line bg-surface-2 space-y-3">
            <p className="text-sm text-ink">{error}</p>
            <Button type="button" variant="secondary" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}

        {!isLoading && !error && status && (
          <>
            {/* Região viva única do painel (filtros, resultado do
                Atualizar, cópias e exportações): existe antes de qualquer ação e
                persiste com zero filtros; aria-live sem role=status/alert. */}
            <p aria-live="polite" aria-atomic="true" className="sr-only">
              {panelAnnouncement && (
                <span key={panelAnnouncement.seq}>{panelAnnouncement.text}</span>
              )}
            </p>
            <section aria-label="Estado de ativação" className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <LockState label="Kill switch global" enabled={status.globalKillSwitchEnabled} />
                <LockState label="Flag da organização" enabled={status.organizationFlagEnabled} />
                <LockState label="Acesso efetivo" enabled={status.effectiveEnabled} />
              </div>
              <p className="text-xs text-ink-2">
                {status.effectiveEnabled
                  ? 'O acesso por chave está efetivo para esta organização.'
                  : 'O acesso por chave está desligado. Esta tela não ativa nada: o kill switch é do operador e a flag da organização é administrada em Feature Flags. Ativar é uma decisão separada.'}
              </p>
              {generatedAtLabel && (
                <p className="text-xs text-ink-2">Resumos atualizados em {generatedAtLabel}.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isRefreshing}
                  aria-busy={isRefreshing}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                  {isRefreshing ? 'Atualizando…' : 'Atualizar'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void copySummary()}
                >
                  <Copy className="w-4 h-4" /> Copiar resumo
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadSummaryTxt()}
                >
                  <Download className="w-4 h-4" /> Baixar resumo .txt
                </Button>
                {/* Feedback visível sem aria-live/role: o anúncio sr-only
                    da região viva única é o canal do resultado. */}
                <span className="text-xs text-ink-2">{copiedSummary ? 'Resumo copiado' : ''}</span>
                {copySummaryError && (
                  <span className="text-xs text-ink-2">Não foi possível copiar o resumo.</span>
                )}
                <p className="text-xs text-ink-2">
                  Recarrega status, lista e auditoria mantendo busca e filtros; a auditoria volta à
                  primeira página do filtro vigente. Sem atualização automática.
                </p>
              </div>
              {refreshError && (
                <div className="p-4 rounded-card border border-line bg-surface-2 space-y-3">
                  <p className="text-sm text-ink">
                    Não foi possível atualizar: {refreshError} Os dados anteriores e os filtros
                    foram mantidos.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isRefreshing}
                    onClick={() => void handleRefresh()}
                  >
                    Tentar atualizar novamente
                  </Button>
                </div>
              )}
            </section>

            {legacyInert > 0 && (
              <div
                role="alert"
                className="flex gap-3 p-4 rounded-card border border-line bg-surface-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-brand-ink dark:text-brand" />
                <div className="space-y-2">
                  <p className="text-sm text-ink">
                    {legacyInert} chave(s) legada(s) sem escopo válido estão inertes e não concedem
                    acesso. Revogue cada uma e crie uma nova com escopos explícitos.
                  </p>
                  {legacyListFilterActive ? (
                    <p className="text-xs font-bold text-ink" role="status">
                      Legadas inertes já filtradas na lista abaixo.
                    </p>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => showStateInList('legacy')}
                    >
                      Ver legadas inertes
                    </Button>
                  )}
                </div>
              </div>
            )}

            {(expiringSoon > 0 || expired > 0) && (
              <div
                role="alert"
                className="flex gap-3 p-4 rounded-card border border-line bg-surface-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-brand-ink dark:text-brand" />
                <div className="space-y-2">
                  <p className="text-sm text-ink">
                    {expiringSoon > 0 &&
                      `${expiringSoon} chave(s) expiram nos próximos ${expiration?.windowDays ?? 30} dias. `}
                    {expired > 0 && `${expired} chave(s) já expiraram e não concedem acesso. `}
                    Faça a rotação: crie uma chave nova, troque no cliente e revogue a antiga. Este
                    aviso aparece só nesta tela — não há notificação automática.
                  </p>
                  {(expiringSoon > 0 || expired > 0) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {expiringSoon > 0 &&
                        (expiringListFilterActive ? (
                          <p className="text-xs font-bold text-ink" role="status">
                            Expirando já filtradas na lista abaixo.
                          </p>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => showStateInList('expiring')}
                          >
                            Ver expirando
                          </Button>
                        ))}
                      {expired > 0 &&
                        (expiredListFilterActive ? (
                          <p className="text-xs font-bold text-ink" role="status">
                            Expiradas já filtradas na lista abaixo.
                          </p>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => showStateInList('expired')}
                          >
                            Ver expiradas
                          </Button>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {(neverUsed > 0 || staleUsage > 0) && (
              <div
                role="alert"
                className="flex gap-3 p-4 rounded-card border border-line bg-surface-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-brand-ink dark:text-brand" />
                <div className="space-y-2">
                  <p className="text-sm text-ink">
                    {neverUsed > 0 &&
                      `${neverUsed} chave(s) nunca foram usadas e foram criadas há mais de ${usage?.windowDays ?? 90} dias. `}
                    {staleUsage > 0 &&
                      `${staleUsage} chave(s) estão sem uso há mais de ${usage?.windowDays ?? 90} dias. `}
                    Revise as chaves esquecidas no filtro “Sem uso recente” e revogue as que não
                    forem mais necessárias — a revogação não é automática.
                  </p>
                  {staleListFilterActive ? (
                    <p className="text-xs font-bold text-ink" role="status">
                      Sem uso recente já filtradas na lista abaixo.
                    </p>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => showStateInList('stale')}
                    >
                      Ver sem uso recente
                    </Button>
                  )}
                </div>
              </div>
            )}

            {deniedTotal > 0 && (
              <div
                role="alert"
                className="flex gap-3 p-4 rounded-card border border-line bg-surface-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-brand-ink dark:text-brand" />
                <div className="space-y-2">
                  <p className="text-sm text-ink">
                    {deniedTotal} acesso(s) por chave foram negados nos últimos{' '}
                    {denied?.windowDays ?? 7} dias
                    {deniedBreakdown ? ` (${deniedBreakdown})` : ''}. Confira os detalhes na
                    Auditoria recente filtrando por “Acesso negado”. Este aviso aparece só nesta
                    tela — não há alerta automático.
                  </p>
                  {deniedAuditFilterActive ? (
                    <p className="text-xs font-bold text-ink" role="status">
                      Negações já filtradas na auditoria abaixo.
                    </p>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => showActionInAudit('API_KEY_ACCESS_DENIED')}
                    >
                      Ver negações na auditoria
                    </Button>
                  )}
                </div>
              </div>
            )}

            {writesTotal > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-ink-2" role="status">
                  {writesTotal} escrita(s) via chave nos últimos {writes?.windowDays ?? 7} dias
                  {writesBreakdown ? ` (${writesBreakdown})` : ''}.
                </p>
                {writeAuditFilterActive ? (
                  <p className="text-xs font-bold text-ink" role="status">
                    Escritas já filtradas na auditoria abaixo.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => showActionInAudit('API_KEY_WRITE')}
                  >
                    Ver escritas na auditoria
                  </Button>
                )}
              </div>
            )}

            {lifecycleCreated + lifecycleRevoked > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-ink-2" role="status">
                  {lifecycleCreated} chave(s) criada(s) e {lifecycleRevoked} revogada(s) nos últimos{' '}
                  {lifecycle?.windowDays ?? 7} dias.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {lifecycleCreated > 0 &&
                    (createdAuditFilterActive ? (
                      <p className="text-xs font-bold text-ink" role="status">
                        Criações já filtradas na auditoria abaixo.
                      </p>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => showActionInAudit('API_KEY_CREATED')}
                      >
                        Ver criações
                      </Button>
                    ))}
                  {lifecycleRevoked > 0 &&
                    (revokedAuditFilterActive ? (
                      <p className="text-xs font-bold text-ink" role="status">
                        Revogações já filtradas na auditoria abaixo.
                      </p>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => showActionInAudit('API_KEY_REVOKED')}
                      >
                        Ver revogações
                      </Button>
                    ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-sm text-ink-2" role="status">
                {usableKeys > 0
                  ? `${usableKeys} chave(s) utilizável(is) de ${totalKeys} chave(s)${usableByScope ? ` · ${usableByScope}` : ''}.`
                  : `Nenhuma chave utilizável nesta organização (${totalKeys} chave(s) no total).`}
              </p>
              {usableKeys > 0 &&
                (activeListFilterActive ? (
                  <p className="text-xs font-bold text-ink" role="status">
                    Ativas já filtradas na lista abaixo.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => showStateInList('active')}
                  >
                    Ver ativas
                  </Button>
                ))}
            </div>
            {revokedKeys > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-ink-2" role="status">
                  {revokedKeys} chave(s) revogada(s) de {totalKeys} chave(s) nesta organização — não
                  concedem acesso.
                </p>
                {revokedListFilterActive ? (
                  <p className="text-xs font-bold text-ink" role="status">
                    Revogadas já filtradas na lista abaixo.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => showStateInList('revoked')}
                  >
                    Ver revogadas
                  </Button>
                )}
              </div>
            )}
            {oldestUsableLabel && (
              <p className="text-sm text-ink-2" role="status">
                {oldestUsableLabel}
              </p>
            )}

            {createdRawKey && (
              <div
                role="alert"
                className="p-4 rounded-card border border-line bg-surface-2 space-y-3"
              >
                <p className="text-sm font-bold text-ink">
                  Copie a chave agora. Ela não será mostrada novamente.
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate text-xs font-mono text-ink bg-surface border border-line rounded px-2 py-2">
                    {createdRawKey}
                  </code>
                  <Button type="button" variant="secondary" onClick={() => void copyRawKey()}>
                    <Copy className="w-4 h-4" /> Copiar
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label="Fechar aviso da chave recém-criada"
                    onClick={closeCreatedRawKey}
                  >
                    Fechar
                  </Button>
                </div>
              </div>
            )}

            <section aria-label="Nova chave" className="space-y-3">
              <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                <KeyRound className="w-4 h-4" /> Nova chave
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="api-key-name" className="text-xs font-bold text-ink">
                    Nome
                  </label>
                  <Input
                    id="api-key-name"
                    ref={createNameRef}
                    value={name}
                    maxLength={80}
                    error={Boolean(createErrors.name)}
                    aria-describedby={createErrors.name ? 'api-key-name-error' : undefined}
                    onChange={(event) => {
                      setName(event.target.value);
                      setCreateErrors((current) => ({ ...current, name: undefined }));
                    }}
                    placeholder="Ex.: integração do parceiro"
                  />
                  {createErrors.name && (
                    <p
                      id="api-key-name-error"
                      className="text-xs text-danger-active dark:text-danger"
                    >
                      {createErrors.name}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label htmlFor="api-key-expires" className="text-xs font-bold text-ink">
                    Expira em (dias, opcional)
                  </label>
                  <Input
                    id="api-key-expires"
                    ref={createExpiresRef}
                    type="number"
                    min={1}
                    max={3650}
                    value={expiresInDays}
                    error={Boolean(createErrors.expires)}
                    aria-describedby={createErrors.expires ? 'api-key-expires-error' : undefined}
                    onChange={(event) => {
                      setExpiresInDays(event.target.value);
                      setCreateErrors((current) => ({ ...current, expires: undefined }));
                    }}
                    placeholder="Sem expiração"
                  />
                  {createErrors.expires && (
                    <p
                      id="api-key-expires-error"
                      className="text-xs text-danger-active dark:text-danger"
                    >
                      {createErrors.expires}
                    </p>
                  )}
                </div>
              </div>
              <fieldset
                className="space-y-2"
                aria-describedby={createErrors.scopes ? 'api-key-scopes-error' : undefined}
              >
                <legend className="text-xs font-bold text-ink">Escopos</legend>
                <div className="flex flex-wrap gap-2">
                  {status.scopes.grantable.map((scope, index) => (
                    <label
                      key={scope}
                      className="flex items-center gap-2 text-xs font-mono text-ink border border-line rounded px-2 py-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        ref={index === 0 ? firstScopeRef : undefined}
                        checked={selectedScopes.includes(scope)}
                        onChange={() => toggleScope(scope)}
                      />
                      {scope}
                    </label>
                  ))}
                  {status.scopes.reserved.map((scope) => (
                    <span
                      key={scope}
                      className="flex items-center gap-2 text-xs font-mono text-ink-2 border border-line rounded px-2 py-1.5"
                      aria-disabled="true"
                    >
                      <input type="checkbox" disabled aria-label={`${scope} reservado`} />
                      {scope} (reservado)
                    </span>
                  ))}
                </div>
                {createErrors.scopes && (
                  <p
                    id="api-key-scopes-error"
                    className="text-xs text-danger-active dark:text-danger"
                  >
                    {createErrors.scopes}
                  </p>
                )}
              </fieldset>
              <Button type="button" disabled={!canCreate} onClick={() => void handleCreate()}>
                {isCreating && <Loader2 className="w-4 h-4 animate-spin" />}
                Criar chave
              </Button>
            </section>

            <section ref={keysSectionRef} aria-label="Chaves existentes" className="space-y-3">
              <h3 ref={keysHeadingRef} tabIndex={-1} className="text-sm font-bold text-ink">
                Chaves existentes
              </h3>
              {keys.length === 0 && (
                <p className="text-sm text-ink-2 p-4 text-center">
                  Nenhuma chave de API criada ainda.
                </p>
              )}
              {keys.length > 0 && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label htmlFor="api-key-search" className="text-xs font-bold text-ink">
                      Buscar chave
                    </label>{' '}
                    <kbd className="font-mono text-[10px] text-ink-2">Ctrl/⌘+Shift+K</kbd>
                    <Input
                      id="api-key-search"
                      ref={keySearchRef}
                      value={keySearch}
                      onChange={(event) => handleKeySearchChange(event.target.value)}
                      onKeyDown={(event) => {
                        // Esc limpa a busca mantendo o foco no campo; já
                        // vazio, o Esc segue o caminho normal (ex.: fechar).
                        if (event.key !== 'Escape' || keySearch === '') return;
                        event.preventDefault();
                        event.stopPropagation();
                        event.nativeEvent.stopImmediatePropagation();
                        handleKeySearchChange('');
                      }}
                      placeholder="Nome ou escopo"
                      aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="api-key-state-filter" className="text-xs font-bold text-ink">
                      Estado
                    </label>
                    <select
                      ref={keyStateFilterRef}
                      id="api-key-state-filter"
                      value={keyStateFilter}
                      onChange={(event) =>
                        handleKeyStateChange(event.target.value as KeyStateFilter)
                      }
                      className="block bg-surface-2 border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {KEY_STATE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="api-key-scope-filter" className="text-xs font-bold text-ink">
                      Escopo
                    </label>
                    <select
                      ref={keyScopeFilterRef}
                      id="api-key-scope-filter"
                      value={keyScopeFilter}
                      onChange={(event) => handleKeyScopeChange(event.target.value)}
                      className="block bg-surface-2 border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <option value="">Todos os escopos</option>
                      {status.scopes.grantable.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope}
                        </option>
                      ))}
                      {status.scopes.reserved.map((scope) => (
                        <option key={scope} value={scope} disabled>
                          {scope} — reservado
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="api-key-sort" className="text-xs font-bold text-ink">
                      Ordenar por
                    </label>
                    <select
                      ref={keySortRef}
                      id="api-key-sort"
                      value={keySort}
                      onChange={(event) => handleKeySortChange(event.target.value as KeySort)}
                      className="block bg-surface-2 border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {KEY_SORT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {keyStateFilter !== 'all' && (
                    <Button
                      type="button"
                      variant="ghost"
                      // Limpa só o Estado, preservando busca, escopo e
                      // ordenação vigentes (diferente de Limpar busca).
                      onClick={() => handleClearPartialFilter('state', 'state-select')}
                    >
                      Limpar estado
                    </Button>
                  )}
                  {keyScopeFilter !== '' && (
                    <Button
                      type="button"
                      variant="ghost"
                      // Limpa só o Escopo (volta a Todos os escopos),
                      // preservando busca, estado e ordenação vigentes.
                      onClick={() => handleClearPartialFilter('scope', 'scope-select')}
                    >
                      Limpar escopo
                    </Button>
                  )}
                  {keySort !== 'server' && (
                    <Button
                      type="button"
                      variant="ghost"
                      // Limpa só a Ordenação (volta ao padrão do servidor),
                      // preservando busca, estado e escopo vigentes.
                      onClick={() => handleClearPartialFilter('sort', 'sort-select')}
                    >
                      Limpar ordenação
                    </Button>
                  )}
                  {keyListFiltered && (
                    <Button type="button" variant="ghost" onClick={handleClearSearchFilters}>
                      Limpar busca
                    </Button>
                  )}
                  {keyListCustomized && (
                    <Button
                      ref={clearAllFiltersRef}
                      type="button"
                      variant="ghost"
                      // Reset geral: busca, estado, escopo e ordenação
                      // voltam ao padrão (Limpar busca mantém a ordenação).
                      onClick={handleClearAllFilters}
                    >
                      Limpar todos os filtros
                    </Button>
                  )}
                  {/* Sem role=status: a região sr-only é o canal único
                      do resultado; o texto visível não duplica. */}
                  <p className="text-xs text-ink-2">
                    {visibleKeys.length} de {keys.length} chaves
                  </p>
                  {activeKeyFilterCount > 0 && (
                    <p className="text-xs text-ink-2">
                      {activeKeyFilterCount}{' '}
                      {activeKeyFilterCount === 1 ? 'filtro ativo' : 'filtros ativos'}
                    </p>
                  )}
                  {activeFilterChips.length > 0 && (
                    <ul aria-label="Filtros ativos" className="flex flex-wrap items-center gap-1.5">
                      {activeFilterChips.map((chip, chipIndex) => (
                        <li
                          key={chip.id}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 py-0.5 pr-1 pl-2 text-xs text-ink"
                        >
                          {chip.label}
                          <button
                            ref={(element) => {
                              if (element) chipButtonRefs.current.set(chip.id, element);
                              else chipButtonRefs.current.delete(chip.id);
                            }}
                            type="button"
                            aria-label={chip.ariaLabel}
                            onClick={() => handleRemoveFilterChip(chipIndex)}
                            className="rounded-full px-1 text-ink-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={visibleKeys.length === 0}
                    onClick={handleExportKeysCsv}
                  >
                    <Download className="w-4 h-4" /> Exportar lista CSV
                  </Button>
                </div>
              )}
              {keys.length > 0 && (
                <p className="text-xs text-ink-2">
                  O CSV da lista exporta só as {visibleKeys.length} chave(s) visíveis com
                  busca/filtros/ordenação vigentes, sem segredo — não é o cadastro completo do
                  servidor.
                </p>
              )}
              {keys.length > 0 && visibleKeys.length === 0 && (
                <p className="text-sm text-ink-2 p-4 text-center">
                  Nenhuma chave para esta busca/filtro.
                </p>
              )}
              {visibleKeys.map((key) => (
                <div
                  key={key.id}
                  className="flex items-start justify-between gap-4 p-4 rounded-card border border-line bg-surface-2"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-ink">
                        {highlightSearch(key.name, keySearch)}
                      </p>
                      {key.legacyInert && (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-brand-ink dark:text-brand bg-brand/10 px-1.5 py-0.5 rounded">
                          Legada inerte
                        </span>
                      )}
                      {key.revokedAt && (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-ink-2 bg-surface border border-line px-1.5 py-0.5 rounded">
                          Revogada
                        </span>
                      )}
                      {expiryBadge(key) && (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-brand-ink dark:text-brand bg-brand/10 px-1.5 py-0.5 rounded">
                          {expiryBadge(key)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-ink-2 break-all">
                      {key.scopes.length > 0
                        ? key.scopes.map((scope, index) => (
                            <Fragment key={`${scope}-${index}`}>
                              {index > 0 ? ', ' : null}
                              {highlightSearch(scope, keySearch)}
                            </Fragment>
                          ))
                        : 'sem escopos'}
                    </p>
                    {key.invalidScopes.length > 0 && (
                      <p className="text-xs text-ink-2">
                        Escopos inválidos (não concedem acesso):{' '}
                        {key.invalidScopes.map((scope, index) => (
                          <Fragment key={`${scope}-${index}`}>
                            {index > 0 ? ', ' : null}
                            {highlightSearch(scope, keySearch)}
                          </Fragment>
                        ))}
                      </p>
                    )}
                    <p className="text-xs text-ink-2">
                      Criada em {formatDate(key.createdAt)} · Expira em {formatDate(key.expiresAt)}{' '}
                      · Último uso {formatDate(key.lastUsedAt)}
                      {key.revokedAt ? ` · Revogada em ${formatDate(key.revokedAt)}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-ink-2" title={key.id}>
                        ID {key.id.slice(0, 8)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Copiar ID da chave ${key.name}`}
                        onClick={() => void copyKeyId(key)}
                      >
                        <Copy className="w-3.5 h-3.5" /> Copiar ID
                      </Button>
                      {/* Feedback visível sem aria-live/role: anúncio na
                          região viva única do painel. */}
                      <span className="text-xs text-ink-2">
                        {copiedKeyId === key.id ? 'ID copiado' : ''}
                      </span>
                      {copyIdError === key.id && (
                        <span className="text-xs text-ink-2">Não foi possível copiar o ID.</span>
                      )}
                    </div>
                  </div>
                  {!key.revokedAt &&
                    (confirmRevokeId === key.id ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          variant="destructive"
                          aria-label={`Confirmar revogação da chave ${key.name}`}
                          disabled={revokingId === key.id}
                          onClick={() => void handleRevoke(key.id)}
                        >
                          Confirmar revogação
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Cancelar revogação da chave ${key.name}`}
                          onClick={() => cancelRevoke(key)}
                        >
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        className="shrink-0"
                        ref={(node: HTMLButtonElement | null) => {
                          if (node) revokeButtonRefs.current.set(key.id, node);
                          else revokeButtonRefs.current.delete(key.id);
                        }}
                        aria-label={`Revogar chave ${key.name}`}
                        onClick={() => setConfirmRevokeId(key.id)}
                      >
                        <Trash2 className="w-4 h-4" /> Revogar
                      </Button>
                    ))}
                </div>
              ))}
            </section>

            <section ref={auditSectionRef} aria-label="Auditoria recente" className="space-y-3">
              <h3 ref={auditHeadingRef} tabIndex={-1} className="text-sm font-bold text-ink">
                Auditoria recente
              </h3>
              <p className="text-xs text-ink-2">
                Emissão, revogação, negações e escritas via chave nesta organização. O motivo
                interno da negação aparece só aqui, para o ADMIN.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor="audit-action-filter" className="text-xs font-bold text-ink">
                    Ação
                  </label>
                  <select
                    ref={auditActionFilterRef}
                    id="audit-action-filter"
                    value={auditFilters.action ?? ''}
                    onChange={(event) =>
                      applyAuditFilters({
                        ...auditFilters,
                        action: event.target.value || undefined,
                      })
                    }
                    className="block bg-surface-2 border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <option value="">Todas as ações</option>
                    {Object.entries(AUDIT_ACTION_LABELS).map(([action, label]) => (
                      <option key={action} value={action}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="audit-key-filter" className="text-xs font-bold text-ink">
                    Chave
                  </label>
                  <select
                    id="audit-key-filter"
                    value={auditFilters.apiKeyId ?? ''}
                    onChange={(event) =>
                      applyAuditFilters({
                        ...auditFilters,
                        apiKeyId: event.target.value || undefined,
                      })
                    }
                    className="block bg-surface-2 border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <option value="">Todas as chaves</option>
                    {keys.map((key) => (
                      <option key={key.id} value={key.id}>
                        {key.name} ({key.id.slice(0, 8)}){key.revokedAt ? ' — revogada' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                {auditFiltered && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      applyAuditFilters({});
                      // O botão some ao limpar; o foco vai ao filtro Ação,
                      // nunca ao corpo da página.
                      auditActionFilterRef.current?.focus();
                    }}
                  >
                    Limpar filtros
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={auditEvents.length === 0}
                  onClick={handleExportAuditCsv}
                >
                  <Download className="w-4 h-4" /> Exportar auditoria CSV
                </Button>
              </div>
              <p className="text-xs text-ink-2">
                O CSV exporta só os {auditEvents.length} evento(s) carregados na tela, com o filtro
                vigente — não é o histórico completo do servidor. Carregue mais para incluir mais
                eventos.
              </p>
              {auditError && (
                <div
                  role="alert"
                  className="p-4 rounded-card border border-line bg-surface-2 space-y-3"
                >
                  <p className="text-sm text-ink">{auditError}</p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void loadAudit(0, auditFilters)}
                  >
                    Tentar novamente
                  </Button>
                </div>
              )}
              {!auditError && auditEvents.length === 0 && !isLoadingAudit && (
                <p className="text-sm text-ink-2 p-4 text-center">
                  {auditFiltered
                    ? 'Nenhum evento de auditoria para este filtro.'
                    : 'Nenhum evento de auditoria de chaves ainda.'}
                </p>
              )}
              {auditEvents.map((event) => (
                <div
                  key={event.id}
                  className="p-3 rounded-card border border-line bg-surface-2 space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-ink">
                      {AUDIT_ACTION_LABELS[event.action] ?? event.action}
                    </p>
                    <p className="text-xs text-ink-2">
                      {new Date(event.timestamp).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <p className="text-xs text-ink-2 break-all">
                    {[
                      event.keyName ? `chave ${event.keyName}` : null,
                      event.apiKeyId ? `id ${event.apiKeyId}` : null,
                      event.reason ? `motivo ${event.reason}` : null,
                      event.scope ? `escopo ${event.scope}` : null,
                      event.route,
                      event.status ? `status ${event.status}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              ))}
              {auditHasMore && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isLoadingAudit}
                  onClick={handleLoadMoreAudit}
                >
                  {isLoadingAudit && <Loader2 className="w-4 h-4 animate-spin" />}
                  Carregar mais
                </Button>
              )}
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Seleção → detalhe e deep link mobile (84 Pia, Squad 80 — push/deep links).
 *
 * Completa a fiação das abas críticas da 31 Noa (#1569): pipeline/tarefas/
 * inbox em `/app/mobile/{pipeline,tarefas,inbox}` ganham rota de detalhe
 * `/app/mobile/<aba>/<id>` para lead, tarefa e conversa. Os callbacks
 * `onSelectDeal/onSelectTask/onSelectThread` que a Noa deixou como porta são
 * produzidos aqui (`createMobileSelectionHandlers`), sem tocar
 * `src/mobile/index.ts` (consolidação G4 do 09 Silas) nem o shell.
 *
 * Sem chutar prefixo (lição Enzo/Navi): só formas exatas e provadas resolvem.
 * `/app/crm360/...` NÃO é pipeline (crm360 é outra tela do shell) e
 * `/api/crm360` não existe no backend — ambos são rejeitados, nunca
 * "corrigidos" por adivinhação. Formas aceitas:
 *  - https://app.birthhub360.com.br/app/mobile/<aba>[/<id>] (host canônico
 *    já usado em deeplinks/handler.ts);
 *  - birthhub360://mobile/<aba>[/<id>] (contrato; registro nativo do host
 *    `mobile` é handoff 81 Enzo/82 Davi/83 Ceci — NÃO verificado em aparelho);
 *  - legado provado do push atual (handler.ts buildPushDeepLink):
 *    birthhub360://crm?lead=<id> [funnel=Negocio] e
 *    birthhub360://activities?activity=<id>.
 * Qualquer outra forma → inválido com fallback seguro, sem inventar destino.
 *
 * Tenant fail-closed: o tenant vem SÓ da sessão (organizationId injetado por
 * quem monta). Link/push nunca carrega tenant — query com tenant/token/PII
 * invalida o link. Sem tenant de sessão, nada resolve para detalhe e nenhuma
 * navegação acontece. Push estruturado pode declarar o tenant de origem;
 * divergente do da sessão → bloqueado sem revelar o registro.
 *
 * Sem PII em URL: id precisa ser opaco. Telefone (o adaptador de inbox da
 * Noa usa phoneE164 como fallback de id), e-mail ou texto livre são
 * rejeitados — a conversa sem contactId opaco fica na aba, com estado
 * honesto, em vez de vazar o número na rota/log.
 */

export type MobileDetailTab = 'pipeline' | 'tarefas' | 'inbox';
export type MobileDetailEntity = 'lead' | 'task' | 'conversation';

export interface MobileDetailTabConfig {
  tab: MobileDetailTab;
  entity: MobileDetailEntity;
  /** Rota da aba (31 Noa, #1569). */
  routePath: string;
  /** Segmento relativo a /app/* para montar o <Route> de detalhe. */
  detailRouteSegment: string;
}

export const MOBILE_DETAIL_TABS: readonly MobileDetailTabConfig[] = [
  {
    tab: 'pipeline',
    entity: 'lead',
    routePath: '/app/mobile/pipeline',
    detailRouteSegment: 'mobile/pipeline/:id',
  },
  {
    tab: 'tarefas',
    entity: 'task',
    routePath: '/app/mobile/tarefas',
    detailRouteSegment: 'mobile/tarefas/:id',
  },
  {
    tab: 'inbox',
    entity: 'conversation',
    routePath: '/app/mobile/inbox',
    detailRouteSegment: 'mobile/inbox/:id',
  },
] as const;

const TAB_BY_ID = new Map(MOBILE_DETAIL_TABS.map((config) => [config.tab, config]));

/** Host canônico dos App/Universal Links (mesmo de deeplinks/handler.ts). */
export const MOBILE_DETAIL_HTTPS_HOST = 'app.birthhub360.com.br';

const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
/** Sequência só de dígitos longa = telefone/documento, não id opaco. */
const DIGITS_ONLY_LONG = /^\d{10,}$/;

/**
 * Id utilizável em rota: opaco, sem PII. Rejeita telefone (com ou sem +),
 * e-mail, espaços, barra, `..` e qualquer escape — o id entra na URL como
 * está, sem encode que esconda PII.
 */
export function isOpaqueRecordId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    OPAQUE_ID.test(value) &&
    !DIGITS_ONLY_LONG.test(value)
  );
}

function looksLikePii(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.includes('@') ||
    /^\+?[\d\s()-]{10,}$/.test(trimmed) ||
    DIGITS_ONLY_LONG.test(trimmed)
  );
}

export type MobileDetailResolution =
  | {
      status: 'ok';
      tab: MobileDetailTab;
      entity: MobileDetailEntity;
      /** null = só a aba, sem registro selecionado. */
      recordId: string | null;
      route: string;
    }
  | {
      status: 'bloqueado';
      reason: 'sem-tenant' | 'outro-tenant' | 'id-pii';
      /** Mensagem honesta para a tela; nunca confirma existência do registro. */
      message: string;
      fallbackRoute: string;
    }
  | {
      status: 'invalido';
      reason: 'formato' | 'prefixo-desconhecido' | 'id-invalido' | 'query-nao-permitida';
      message: string;
      fallbackRoute: string;
    };

const FALLBACK_ROUTE = '/app';

function invalid(
  reason: Extract<MobileDetailResolution, { status: 'invalido' }>['reason'],
  fallbackRoute: string = FALLBACK_ROUTE,
): MobileDetailResolution {
  return {
    status: 'invalido',
    reason,
    message: 'Este link não leva a uma tela conhecida.',
    fallbackRoute,
  };
}

function blocked(
  reason: Extract<MobileDetailResolution, { status: 'bloqueado' }>['reason'],
  fallbackRoute: string,
): MobileDetailResolution {
  const message =
    reason === 'sem-tenant'
      ? 'Sessão sem organização — não foi possível abrir este registro.'
      : reason === 'outro-tenant'
        ? 'Este registro pertence a outra organização.'
        : 'Esta conversa ainda não tem um identificador seguro para abrir o detalhe.';
  return { status: 'bloqueado', reason, message, fallbackRoute };
}

function resolveTabAndId(
  tab: MobileDetailTab,
  recordId: string | null,
  sessionTenantId: string | null | undefined,
): MobileDetailResolution {
  const config = TAB_BY_ID.get(tab) as MobileDetailTabConfig;
  if (recordId !== null && !isOpaqueRecordId(recordId)) {
    return looksLikePii(recordId)
      ? blocked('id-pii', config.routePath)
      : invalid('id-invalido', config.routePath);
  }
  if (!sessionTenantId?.trim()) {
    return blocked('sem-tenant', config.routePath);
  }
  return {
    status: 'ok',
    tab,
    entity: config.entity,
    recordId,
    route: recordId === null ? config.routePath : `${config.routePath}/${recordId}`,
  };
}

/** Rota de detalhe a partir da seleção numa aba da Noa (tenant da sessão). */
export function buildMobileDetailRoute(
  tab: MobileDetailTab,
  recordId: string,
  sessionTenantId: string | null | undefined,
): MobileDetailResolution {
  if (!TAB_BY_ID.has(tab)) return invalid('prefixo-desconhecido');
  return resolveTabAndId(tab, recordId, sessionTenantId);
}

/**
 * Callbacks de seleção no formato exato das props da Noa
 * (`onSelectDeal/onSelectTask/onSelectThread`). Só navega em `ok`; bloqueio
 * ou id inválido devolve a resolução para a tela mostrar o estado honesto —
 * nunca navega para rota chutada nem com PII.
 */
export function createMobileSelectionHandlers(options: {
  sessionTenantId: string | null | undefined;
  navigate: (route: string) => void;
}): {
  onSelectDeal: (dealId: string) => MobileDetailResolution;
  onSelectTask: (taskId: string) => MobileDetailResolution;
  onSelectThread: (threadId: string) => MobileDetailResolution;
} {
  const select = (tab: MobileDetailTab) => (recordId: string) => {
    const resolution = buildMobileDetailRoute(tab, recordId, options.sessionTenantId);
    if (resolution.status === 'ok') options.navigate(resolution.route);
    return resolution;
  };
  return {
    onSelectDeal: select('pipeline'),
    onSelectTask: select('tarefas'),
    onSelectThread: select('inbox'),
  };
}

/**
 * Lê uma rota interna já montada: aba ou detalhe das telas críticas.
 * `/app/crm360/...`, segmento extra ou id não opaco → inválido (sem chute).
 */
export function parseMobileDetailRoute(
  pathname: string,
  sessionTenantId: string | null | undefined,
): MobileDetailResolution {
  const clean = pathname.trim().replace(/\/+$/, '');
  const segments = clean.split('/').filter(Boolean);
  if (segments[0] !== 'app' || segments[1] !== 'mobile' || segments.length < 3) {
    return invalid('prefixo-desconhecido');
  }
  const tab = segments[2] as MobileDetailTab;
  if (!TAB_BY_ID.has(tab) || segments.length > 4) {
    return invalid('prefixo-desconhecido');
  }
  let recordId: string | null = null;
  if (segments.length === 4) {
    try {
      recordId = decodeURIComponent(segments[3]);
    } catch {
      return invalid('id-invalido');
    }
  }
  return resolveTabAndId(tab, recordId, sessionTenantId);
}

/** Chaves de query que nunca podem vir num link (tenant, segredo, PII). */
const FORBIDDEN_QUERY_KEYS = new Set([
  'tenant',
  'tenantid',
  'organization',
  'organizationid',
  'token',
  'auth',
  'email',
  'phone',
  'telefone',
  'cpf',
  'cnpj',
]);

function hasForbiddenQuery(params: URLSearchParams): boolean {
  for (const key of params.keys()) {
    if (FORBIDDEN_QUERY_KEYS.has(key.toLowerCase())) return true;
  }
  return false;
}

/**
 * Resolve deep link (universal link, scheme ou legado do push) para a rota
 * de detalhe mobile. Entrada não confiável: forma fora da allowlist exata é
 * inválida; tenant só da sessão.
 */
export function resolveMobileDeepLink(
  rawUrl: string,
  sessionTenantId: string | null | undefined,
): MobileDetailResolution {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return invalid('formato');
  }
  if (hasForbiddenQuery(parsed.searchParams)) return invalid('query-nao-permitida');

  const segments = parsed.pathname.split('/').filter(Boolean);

  if (parsed.protocol === 'https:') {
    if (parsed.hostname.toLowerCase() !== MOBILE_DETAIL_HTTPS_HOST) {
      return invalid('prefixo-desconhecido');
    }
    if ([...parsed.searchParams.keys()].length > 0) return invalid('query-nao-permitida');
    return parseMobileDetailRoute(`/${segments.join('/')}`, sessionTenantId);
  }

  if (parsed.protocol !== 'birthhub360:') return invalid('formato');
  const host = parsed.hostname.toLowerCase();

  // Contrato novo: birthhub360://mobile/<aba>[/<id>] — sem query.
  if (host === 'mobile') {
    if ([...parsed.searchParams.keys()].length > 0) return invalid('query-nao-permitida');
    return parseMobileDetailRoute(`/app/mobile/${segments.join('/')}`, sessionTenantId);
  }

  // Legado provado (buildPushDeepLink em handler.ts): lead/deal e activity.
  if (host === 'crm' && segments.length === 0) {
    const leadId = parsed.searchParams.get('lead');
    const funnel = parsed.searchParams.get('funnel');
    const extra = [...parsed.searchParams.keys()].filter(
      (key) => key !== 'lead' && key !== 'funnel',
    );
    if (!leadId || extra.length > 0 || (funnel !== null && funnel !== 'Negocio')) {
      return invalid('formato');
    }
    return resolveTabAndId('pipeline', leadId, sessionTenantId);
  }
  if (host === 'activities' && segments.length === 0) {
    const activityId = parsed.searchParams.get('activity');
    const extra = [...parsed.searchParams.keys()].filter((key) => key !== 'activity');
    if (!activityId || extra.length > 0) return invalid('formato');
    return resolveTabAndId('tarefas', activityId, sessionTenantId);
  }

  return invalid('prefixo-desconhecido');
}

/**
 * Resolve o toque num push estruturado. `kind` fora da allowlist não ganha
 * destino inventado. `tenantId` declarado pelo push é só conferência:
 * divergente da sessão bloqueia sem revelar o registro; ausente, vale a
 * sessão (e sem sessão, bloqueia).
 */
export function resolvePushPayload(
  payload: unknown,
  sessionTenantId: string | null | undefined,
): MobileDetailResolution {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return invalid('formato');
  }
  const record = payload as Record<string, unknown>;
  const kind = typeof record.kind === 'string' ? record.kind : null;
  const tabByKind: Record<string, MobileDetailTab> = {
    lead: 'pipeline',
    deal: 'pipeline',
    task: 'tarefas',
    activity: 'tarefas',
    conversation: 'inbox',
  };
  const tab = kind === null ? undefined : tabByKind[kind];
  if (!tab) return invalid('prefixo-desconhecido');

  const config = TAB_BY_ID.get(tab) as MobileDetailTabConfig;
  if (!sessionTenantId?.trim()) return blocked('sem-tenant', config.routePath);
  const declaredTenant =
    typeof record.tenantId === 'string' && record.tenantId.trim()
      ? record.tenantId.trim()
      : null;
  if (declaredTenant !== null && declaredTenant !== sessionTenantId.trim()) {
    return blocked('outro-tenant', config.routePath);
  }
  const recordId = typeof record.recordId === 'string' ? record.recordId : null;
  if (recordId === null) return invalid('id-invalido', config.routePath);
  return resolveTabAndId(tab, recordId, sessionTenantId);
}

/* Estado honesto do detalhe após buscar o registro -------------------- */

export type MobileDetailLoadState =
  | 'ok'
  | 'nao-encontrado'
  | 'sem-permissao'
  | 'sessao-expirada'
  | 'sem-tenant'
  | 'erro-retry';

export interface MobileDetailLoadOutcome {
  state: MobileDetailLoadState;
  message: string;
  canRetry: boolean;
  /** Só true quando o registro pode ser exibido. */
  revealRecord: boolean;
}

/**
 * Classifica o resultado da busca do detalhe sem fabricar dado e sem vazar
 * existência entre tenants: registro de outra organização (ou 404) vira
 * "não encontrado"; 403 é "sem permissão"; rede/5xx é erro com retry.
 */
export function classifyDetailLoadOutcome(input: {
  sessionTenantId: string | null | undefined;
  httpStatus?: number | null;
  recordTenantId?: string | null;
}): MobileDetailLoadOutcome {
  if (!input.sessionTenantId?.trim()) {
    return {
      state: 'sem-tenant',
      message: 'Sessão sem organização — não foi possível abrir este registro.',
      canRetry: false,
      revealRecord: false,
    };
  }
  const status = input.httpStatus ?? null;
  if (status === 401) {
    return {
      state: 'sessao-expirada',
      message: 'Sua sessão expirou. Entre novamente para abrir este registro.',
      canRetry: false,
      revealRecord: false,
    };
  }
  if (status === 403) {
    return {
      state: 'sem-permissao',
      message: 'Você não tem permissão para ver este registro.',
      canRetry: false,
      revealRecord: false,
    };
  }
  if (status === 404) {
    return {
      state: 'nao-encontrado',
      message: 'Este registro não foi encontrado. Ele pode ter sido removido.',
      canRetry: false,
      revealRecord: false,
    };
  }
  if (status !== null && status >= 200 && status < 300) {
    const recordTenant = input.recordTenantId?.trim();
    if (recordTenant && recordTenant !== input.sessionTenantId.trim()) {
      // Não confirmar que o registro existe em outra organização.
      return {
        state: 'nao-encontrado',
        message: 'Este registro não foi encontrado. Ele pode ter sido removido.',
        canRetry: false,
        revealRecord: false,
      };
    }
    return { state: 'ok', message: '', canRetry: false, revealRecord: true };
  }
  return {
    state: 'erro-retry',
    message: 'Não foi possível carregar este registro. Tente novamente.',
    canRetry: true,
    revealRecord: false,
  };
}

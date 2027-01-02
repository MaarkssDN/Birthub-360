/**
 * Payload de push para deep link mobile sem PII (68 Paco, Squad 60 —
 * notificações; handoff da 84 Pia, PR draft #1572).
 *
 * Contrato da Pia (`src/mobile/deeplinks/detailResolution.ts`,
 * `resolvePushPayload`): o toque no push resolve a partir de
 * `{ kind, recordId, tenantId }`, com kind na allowlist de entidade
 * (lead/deal → pipeline, task/activity → tarefas, conversation → inbox),
 * tenant divergente da sessão bloqueando sem revelar o registro e id
 * obrigatoriamente opaco. Este módulo é o lado EMISSOR/validador desse
 * contrato, sobre a entrega N77 (push de lead quente/tarefa):
 *
 * - Payload tem EXATAMENTE três campos: kind, recordId opaco, tenantId.
 *   Telefone, e-mail, nome, token ou qualquer campo extra é rejeitado —
 *   nunca "limpo" em silêncio, porque limpar esconderia o vazamento.
 * - `kind` aqui é kind de ENTIDADE (vocabulário da Pia). Não confundir com
 *   o NotificationKind em PT do N77 (Alerta/Erro) nem com o tipo do alerta
 *   (hot_lead/task_due/task_overdue): `payloadFromAlertDecision` faz a
 *   tradução uma única vez, sem criar vocabulário paralelo.
 * - tenantId viaja no payload (conferência contra a sessão), NUNCA na URL:
 *   `buildMobileDeepLinkUrl` gera `birthhub360://mobile/<aba>/<id>` sem
 *   query, sem tenant, sem PII.
 * - Tenant divergente ou ausente bloqueia fail-closed com mensagem
 *   genérica e fallback `/app`: a resposta não ecoa recordId/kind/rota,
 *   para não confirmar existência nem tipo do registro de outro tenant.
 *   (Mais estrito que o resolver da Pia, que aceita tenant ausente e cai
 *   para a aba; aqui o payload estruturado exige tenant declarado —
 *   divergência registrada no handoff para G4 decidir.)
 * - Legado provado do push atual (`buildPushDeepLink` em
 *   `src/mobile/deeplinks/handler.ts`): `birthhub360://crm?lead=<id>`
 *   (com `funnel=Negocio` = deal, não lead) e
 *   `birthhub360://activities?activity=<id>`. Só essas formas exatas
 *   mapeiam; `crm?deal=`, `contacts?contact=`, prefixo parecido
 *   (crm360) ou query com tenant/token/PII são inválidos — sem chutar
 *   prefixo nem inventar destino para entidade sem aba mobile.
 *
 * Limite honesto: a checagem de id opaco é de FORMA (regex + não-telefone).
 * Um nome de uma palavra só tem forma de id; a garantia real é a
 * proveniência — o builder só aceita recordId/entityId, e campo de
 * nome/telefone/e-mail/token nem entra (chaves estritas). Quem integra
 * deve passar o id opaco da entidade, nunca o fallback phoneE164.
 *
 * Sem envio real: nada aqui chama FCM/APNS nem o sender existente
 * (`pushDispatch.ts`, 84). `toPushData` só entrega o mapa de strings que
 * o sender colocaria no `data` do push.
 */

export type PushDeepLinkKind = 'lead' | 'deal' | 'task' | 'activity' | 'conversation';

export type PushDeepLinkTab = 'pipeline' | 'tarefas' | 'inbox';

export interface PushDeepLinkPayload {
  kind: PushDeepLinkKind;
  /** Id opaco do registro. Nunca telefone/e-mail/nome. */
  recordId: string;
  /** Tenant de origem, só para conferência contra a sessão. Nunca na URL. */
  tenantId: string;
}

/** Mesmo mapa kind→aba do `resolvePushPayload` da Pia (#1572). */
export const PUSH_KIND_TAB: Readonly<Record<PushDeepLinkKind, PushDeepLinkTab>> = Object.freeze({
  lead: 'pipeline',
  deal: 'pipeline',
  task: 'tarefas',
  activity: 'tarefas',
  conversation: 'inbox',
});

const KINDS: ReadonlySet<string> = new Set(Object.keys(PUSH_KIND_TAB));
const ALLOWED_KEYS: ReadonlySet<string> = new Set(['kind', 'recordId', 'tenantId']);

/** Mesma forma de id opaco da Pia: sem escape, sem PII disfarçada. */
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
/** Sequência só de dígitos longa = telefone/documento, não id opaco. */
const DIGITS_ONLY_LONG = /^\d{10,}$/;

export function isOpaquePushRecordId(value: unknown): value is string {
  return typeof value === 'string' && OPAQUE_ID.test(value) && !DIGITS_ONLY_LONG.test(value);
}

function looksLikePii(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.includes('@') ||
    /^\+?[\d\s().-]{10,}$/.test(trimmed) ||
    DIGITS_ONLY_LONG.test(trimmed)
  );
}

export type PushPayloadValidation =
  | {
      status: 'ok';
      payload: PushDeepLinkPayload;
      tab: PushDeepLinkTab;
      /** Rota interna do detalhe (abas da 31 Noa via contrato da Pia). */
      route: string;
      /** Deep link sem tenant e sem query: birthhub360://mobile/<aba>/<id>. */
      deepLink: string;
    }
  | {
      status: 'bloqueado';
      reason: 'sem-tenant' | 'outro-tenant' | 'id-pii';
      /** Genérica de propósito: não confirma existência nem tipo do registro. */
      message: string;
      fallbackRoute: string;
    }
  | {
      status: 'invalido';
      reason:
        | 'formato'
        | 'kind-desconhecido'
        | 'campo-nao-permitido'
        | 'id-invalido'
        | 'tenant-invalido'
        | 'prefixo-desconhecido'
        | 'query-nao-permitida';
      message: string;
      fallbackRoute: string;
    };

const FALLBACK_ROUTE = '/app';
const GENERIC_BLOCKED_MESSAGE = 'Não foi possível abrir este registro.';
const GENERIC_INVALID_MESSAGE = 'Este link não leva a uma tela conhecida.';

function blocked(
  reason: Extract<PushPayloadValidation, { status: 'bloqueado' }>['reason'],
): PushPayloadValidation {
  return { status: 'bloqueado', reason, message: GENERIC_BLOCKED_MESSAGE, fallbackRoute: FALLBACK_ROUTE };
}

function invalid(
  reason: Extract<PushPayloadValidation, { status: 'invalido' }>['reason'],
): PushPayloadValidation {
  return { status: 'invalido', reason, message: GENERIC_INVALID_MESSAGE, fallbackRoute: FALLBACK_ROUTE };
}

function ok(payload: PushDeepLinkPayload): PushPayloadValidation {
  const tab = PUSH_KIND_TAB[payload.kind];
  return {
    status: 'ok',
    payload,
    tab,
    route: `/app/mobile/${tab}/${payload.recordId}`,
    deepLink: `birthhub360://mobile/${tab}/${payload.recordId}`,
  };
}

/**
 * Valida um payload estruturado (entrada não confiável: veio do push).
 * Não lança; não ecoa valores recebidos em nenhuma resposta de erro.
 */
export function validatePushDeepLinkPayload(
  payload: unknown,
  sessionTenantId: string | null | undefined,
): PushPayloadValidation {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return invalid('formato');
  }
  const record = payload as Record<string, unknown>;
  // Chave extra (phone/email/name/token/...) invalida: payload é só os 3 campos.
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) return invalid('campo-nao-permitido');
  }
  if (typeof record.kind !== 'string' || !KINDS.has(record.kind)) {
    return invalid('kind-desconhecido');
  }
  if (looksLikePii(record.recordId)) return blocked('id-pii');
  if (!isOpaquePushRecordId(record.recordId)) return invalid('id-invalido');
  if (!isOpaquePushRecordId(record.tenantId)) return invalid('tenant-invalido');

  const sessionTenant = typeof sessionTenantId === 'string' ? sessionTenantId.trim() : '';
  if (!sessionTenant) return blocked('sem-tenant');
  if (record.tenantId !== sessionTenant) return blocked('outro-tenant');

  return ok({
    kind: record.kind as PushDeepLinkKind,
    recordId: record.recordId,
    tenantId: record.tenantId,
  });
}

function fail(reason: string): never {
  // Mensagem sem ecoar valor recebido: erro de builder vai para log.
  throw new Error(`pushDeepLinkPayload: ${reason}`);
}

/**
 * Monta o payload do lado emissor. Entrada inválida lança erro visível
 * (mesmo estilo do N77), nunca emite payload parcial ou com PII.
 */
export function buildPushDeepLinkPayload(input: unknown): PushDeepLinkPayload {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    fail('entrada ausente');
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) fail('campo nao permitido no payload');
  }
  if (typeof record.kind !== 'string' || !KINDS.has(record.kind)) fail('kind desconhecido');
  if (looksLikePii(record.recordId)) fail('recordId parece PII (telefone/e-mail)');
  if (!isOpaquePushRecordId(record.recordId)) fail('recordId nao opaco');
  if (!isOpaquePushRecordId(record.tenantId)) fail('tenantId nao opaco');
  return Object.freeze({
    kind: record.kind as PushDeepLinkKind,
    recordId: record.recordId,
    tenantId: record.tenantId,
  });
}

export interface AlertDecisionForPush {
  /** Tipo do N77: hot_lead | task_due | task_overdue. */
  type: string;
  /** Status do N77; só `dispatch` vira push. Ausente = decisão já de envio. */
  status?: string | null;
  /** Entidade do handler legado (lead/deal/activity/...), se conhecida. */
  entity?: string | null;
  entityId: string;
  organizationId: string;
}

/**
 * Traduz a decisão do N77 para o payload da Pia. `suppressed`/`not_urgent`
 * não geram push (retorna null, não é erro). Entidade sem aba mobile
 * (contact/company) ou incompatível com o tipo lança — sem inventar destino.
 */
export function payloadFromAlertDecision(
  decision: AlertDecisionForPush,
): PushDeepLinkPayload | null {
  if (!decision || typeof decision !== 'object') fail('decisao ausente');
  if (decision.status != null && decision.status !== 'dispatch') return null;

  let kind: PushDeepLinkKind;
  if (decision.type === 'hot_lead') {
    if (decision.entity == null || decision.entity === 'lead') kind = 'lead';
    else if (decision.entity === 'deal') kind = 'deal';
    else fail('entidade incompativel com hot_lead');
  } else if (decision.type === 'task_due' || decision.type === 'task_overdue') {
    if (decision.entity == null || decision.entity === 'task' || decision.entity === 'activity') {
      kind = 'task';
    } else {
      fail('entidade incompativel com tarefa');
    }
  } else {
    fail('tipo de alerta desconhecido');
  }

  return buildPushDeepLinkPayload({
    kind,
    recordId: decision.entityId,
    tenantId: decision.organizationId,
  });
}

/** Mapa de strings para o `data` do push (FCM/APNS). Só os 3 campos. */
export function toPushData(payload: PushDeepLinkPayload): Record<string, string> {
  const valid = buildPushDeepLinkPayload(payload);
  return { kind: valid.kind, recordId: valid.recordId, tenantId: valid.tenantId };
}

/** URL do deep link: sem tenant, sem query, sem PII. */
export function buildMobileDeepLinkUrl(payload: PushDeepLinkPayload): string {
  const valid = buildPushDeepLinkPayload(payload);
  return `birthhub360://mobile/${PUSH_KIND_TAB[valid.kind]}/${valid.recordId}`;
}

/**
 * Mapeia o link legado provado do push atual para o payload estruturado.
 * O tenant vem de quem chama (sessão/emissor), nunca da URL: query com
 * tenant/token/PII ou qualquer chave fora da forma exata é inválida.
 * `funnel=Negocio` preserva a semântica do handler: é deal, não lead.
 */
export function parseLegacyPushDeepLink(
  rawUrl: string,
  tenantId: string | null | undefined,
): PushPayloadValidation {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return invalid('formato');
  }
  if (
    parsed.protocol !== 'birthhub360:' ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.hash
  ) {
    return invalid('prefixo-desconhecido');
  }
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length > 0) return invalid('prefixo-desconhecido');

  const keys = [...parsed.searchParams.keys()];
  const duplicated = keys.some((key, index) => keys.indexOf(key) !== index);
  if (duplicated) return invalid('query-nao-permitida');

  let kind: PushDeepLinkKind;
  let recordId: string | null;
  if (host === 'crm') {
    const funnel = parsed.searchParams.get('funnel');
    const extra = keys.filter((key) => key !== 'lead' && key !== 'funnel');
    if (extra.length > 0) return invalid('query-nao-permitida');
    if (funnel !== null && funnel !== 'Negocio') return invalid('query-nao-permitida');
    recordId = parsed.searchParams.get('lead');
    kind = funnel === 'Negocio' ? 'deal' : 'lead';
  } else if (host === 'activities') {
    const extra = keys.filter((key) => key !== 'activity');
    if (extra.length > 0) return invalid('query-nao-permitida');
    recordId = parsed.searchParams.get('activity');
    kind = 'task';
  } else {
    // contacts/companies/notifications/crm360: sem aba de detalhe no
    // contrato da Pia — inválido explícito, nunca alias chutado.
    return invalid('prefixo-desconhecido');
  }

  if (!recordId) return invalid('id-invalido');
  if (!tenantId?.trim()) return blocked('sem-tenant');
  // Reusa a validação completa (PII, tenant da sessão) sem duplicar regra.
  return validatePushDeepLinkPayload({ kind, recordId, tenantId }, tenantId);
}

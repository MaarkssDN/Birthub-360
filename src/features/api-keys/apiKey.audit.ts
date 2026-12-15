// src/features/api-keys/apiKey.audit.ts
//
// Consulta somente leitura da trilha de auditoria apiKey para o ADMIN da
// organização: emissão/revogação de chave e, quando as travas um dia forem
// ligadas por decisão separada, negações e escritas via chave. Escopada à
// org da sessão (tenantId), paginada com teto, sem payload/PII/hash/chave
// bruta — só campos já auditados, com whitelist sobre o `details` gravado.
//
// O motivo interno da negação (revogada vs expirada vs escopo) aparece aqui
// porque quem lê é ADMIN autenticado da própria organização; para o cliente
// máquina-a-máquina a resposta continua 401/403 indistinguível
// (anti-enumeração). Nada aqui ativa trava alguma.

import { prisma } from '../../lib/prisma.js';

export const API_KEY_AUDIT_ACTIONS = [
  'API_KEY_CREATED',
  'API_KEY_REVOKED',
  'API_KEY_ACCESS_DENIED',
  'API_KEY_WRITE',
] as const;

export type ApiKeyAuditAction = (typeof API_KEY_AUDIT_ACTIONS)[number];

export const API_KEY_AUDIT_DEFAULT_LIMIT = 20;
export const API_KEY_AUDIT_MAX_LIMIT = 100;

export interface ApiKeyAuditEvent {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  /** `apikey:<id>` em negação/escrita; id do usuário ADMIN em emissão/revogação. */
  actorId: string | null;
  /** Chave envolvida, derivada do ator ou da entidade APIKey. */
  apiKeyId: string | null;
  /** Motivo interno da negação (só API_KEY_ACCESS_DENIED). */
  reason: string | null;
  /** Escopo exigido/usado, quando auditado. */
  scope: string | null;
  route: string | null;
  status: number | null;
  /** Nome/escopos da chave no ato da emissão (só API_KEY_CREATED). */
  keyName: string | null;
  keyScopes: string[] | null;
  timestamp: Date;
}

export interface ApiKeyAuditQuery {
  limit: number;
  offset: number;
  action?: ApiKeyAuditAction;
  apiKeyId?: string;
}

interface AuditLogRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  details: string | null;
  timestamp: Date;
}

export interface ApiKeyAuditDeps {
  findMany?: (args: unknown) => Promise<AuditLogRow[]>;
  count?: (args: unknown) => Promise<number>;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function parseAfterState(details: string | null): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed = JSON.parse(details) as { afterState?: unknown };
    return parsed.afterState && typeof parsed.afterState === 'object'
      ? (parsed.afterState as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toEvent(row: AuditLogRow): ApiKeyAuditEvent {
  // Whitelist explícita: qualquer outro campo gravado em details (ex.:
  // idempotencyKeyHash) nunca sai nesta resposta.
  const after = parseAfterState(row.details);
  const apiKeyId = row.actorId?.startsWith('apikey:')
    ? row.actorId.slice('apikey:'.length)
    : row.entity === 'APIKey'
      ? row.entityId
      : null;
  return {
    id: row.id,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    actorId: row.actorId,
    apiKeyId,
    reason: asString(after.reason),
    scope: asString(after.scope) ?? asString(after.requiredScope),
    route: asString(after.route),
    status: typeof after.status === 'number' ? after.status : null,
    keyName: asString(after.name),
    keyScopes: Array.isArray(after.scopes)
      ? after.scopes.filter((s): s is string => typeof s === 'string')
      : null,
    timestamp: row.timestamp,
  };
}

export async function listApiKeyAuditEvents(
  organizationId: string,
  query: ApiKeyAuditQuery,
  deps: ApiKeyAuditDeps = {},
): Promise<{ events: ApiKeyAuditEvent[]; total: number }> {
  const limit = Math.min(Math.max(query.limit, 1), API_KEY_AUDIT_MAX_LIMIT);
  const offset = Math.max(query.offset, 0);
  const where = {
    tenantId: organizationId,
    action: { in: query.action ? [query.action] : [...API_KEY_AUDIT_ACTIONS] },
    ...(query.apiKeyId
      ? {
          // Emissão/revogação/negação gravam entity APIKey + entityId da
          // chave; escrita grava ator apikey:<id> e entidade do recurso.
          OR: [
            { entity: 'APIKey', entityId: query.apiKeyId },
            { actorId: `apikey:${query.apiKeyId}` },
          ],
        }
      : {}),
  };
  const findMany =
    deps.findMany ??
    ((args: unknown) => prisma.auditLog.findMany(args as never) as Promise<AuditLogRow[]>);
  const count = deps.count ?? ((args: unknown) => prisma.auditLog.count(args as never));
  const [rows, total] = await Promise.all([
    findMany({
      where,
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        actorId: true,
        details: true,
        timestamp: true,
      },
    }),
    count({ where }),
  ]);
  return { events: rows.map(toEvent), total };
}

/** Janela dos resumos de atividade recente (negações/escritas) do ADMIN. */
export const API_KEY_RECENT_ACTIVITY_WINDOW_DAYS = 7;

/**
 * Motivos internos de negação já auditados pelo middleware/serviço.
 * `not_found` não entra: chave inexistente não tem organização, então não é
 * auditada por tenant. Motivo fora desta lista (ou ausente) cai em `other`.
 */
export const API_KEY_DENIAL_REASONS = [
  'revoked',
  'expired',
  'organization_not_enabled',
  'insufficient_scope',
  'invalid',
  'other',
] as const;

export type ApiKeyDenialReasonSummaryKey = (typeof API_KEY_DENIAL_REASONS)[number];

export interface ApiKeyDeniedSummary {
  /** Janela, em dias, da contagem de negações recentes. */
  windowDays: number;
  /** Eventos API_KEY_ACCESS_DENIED da organização dentro da janela. */
  total: number;
  /** Quebra por motivo interno — só contagens, sem IP/PII/segredo. */
  byReason: Record<ApiKeyDenialReasonSummaryKey, number>;
}

/** Escopos de escrita já auditados; fora da lista (ou ausente) cai em `other`. */
export const API_KEY_WRITE_SCOPES = ['leads:write', 'deals:write', 'other'] as const;

export type ApiKeyWriteScopeSummaryKey = (typeof API_KEY_WRITE_SCOPES)[number];

export interface ApiKeyWriteSummary {
  /** Janela, em dias, da contagem de escritas recentes. */
  windowDays: number;
  /** Eventos API_KEY_WRITE da organização dentro da janela. */
  total: number;
  /** Quebra por escopo auditado — só contagens, sem payload/PII/segredo. */
  byScope: Record<ApiKeyWriteScopeSummaryKey, number>;
}

export interface ApiKeyLifecycleSummary {
  /** Janela, em dias, das contagens de criação/revogação recentes. */
  windowDays: number;
  /** Eventos API_KEY_CREATED da organização dentro da janela. */
  created: number;
  /** Eventos API_KEY_REVOKED da organização dentro da janela. */
  revoked: number;
}

export interface ApiKeyRecentActivity {
  deniedSummary: ApiKeyDeniedSummary;
  writeSummary: ApiKeyWriteSummary;
  lifecycleSummary: ApiKeyLifecycleSummary;
}

export interface ApiKeyRecentActivityDeps {
  findMany?: (args: unknown) => Promise<Array<{ action: string; details: string | null }>>;
}

/**
 * Negações, escritas, criações e revogações recentes só da organização
 * numa consulta só ao AuditLog (as 4 ações apiKey, índice existente,
 * sem migração). O motivo interno da negação aparece só para ADMIN
 * autenticado da própria org; o cliente da API v1 continua com 401/403
 * indistinguível. Select só de action/details: sem IP/PII/payload/segredo.
 */
export async function summarizeApiKeyRecentActivity(
  organizationId: string,
  now: Date = new Date(),
  deps: ApiKeyRecentActivityDeps = {},
): Promise<ApiKeyRecentActivity> {
  const since = new Date(now.getTime() - API_KEY_RECENT_ACTIVITY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const findMany =
    deps.findMany ??
    ((args: unknown) =>
      prisma.auditLog.findMany(args as never) as Promise<
        Array<{ action: string; details: string | null }>
      >);
  const rows = await findMany({
    where: {
      tenantId: organizationId,
      action: { in: [...API_KEY_AUDIT_ACTIONS] },
      timestamp: { gte: since },
    },
    select: { action: true, details: true },
  });
  const byReason = Object.fromEntries(API_KEY_DENIAL_REASONS.map((r) => [r, 0])) as Record<
    ApiKeyDenialReasonSummaryKey,
    number
  >;
  const byScope = Object.fromEntries(API_KEY_WRITE_SCOPES.map((r) => [r, 0])) as Record<
    ApiKeyWriteScopeSummaryKey,
    number
  >;
  let deniedTotal = 0;
  let writeTotal = 0;
  let createdTotal = 0;
  let revokedTotal = 0;
  for (const row of rows) {
    const after = parseAfterState(row.details);
    if (row.action === 'API_KEY_ACCESS_DENIED') {
      deniedTotal += 1;
      const reason = asString(after.reason);
      const key = (API_KEY_DENIAL_REASONS as readonly string[]).includes(reason ?? '')
        ? (reason as ApiKeyDenialReasonSummaryKey)
        : 'other';
      byReason[key] += 1;
    } else if (row.action === 'API_KEY_WRITE') {
      writeTotal += 1;
      const scope = asString(after.scope);
      const key = (API_KEY_WRITE_SCOPES as readonly string[]).includes(scope ?? '')
        ? (scope as ApiKeyWriteScopeSummaryKey)
        : 'other';
      byScope[key] += 1;
    } else if (row.action === 'API_KEY_CREATED') {
      createdTotal += 1;
    } else if (row.action === 'API_KEY_REVOKED') {
      revokedTotal += 1;
    }
  }
  return {
    deniedSummary: {
      windowDays: API_KEY_RECENT_ACTIVITY_WINDOW_DAYS,
      total: deniedTotal,
      byReason,
    },
    writeSummary: {
      windowDays: API_KEY_RECENT_ACTIVITY_WINDOW_DAYS,
      total: writeTotal,
      byScope,
    },
    lifecycleSummary: {
      windowDays: API_KEY_RECENT_ACTIVITY_WINDOW_DAYS,
      created: createdTotal,
      revoked: revokedTotal,
    },
  };
}

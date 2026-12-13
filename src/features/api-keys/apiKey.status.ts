// src/features/api-keys/apiKey.status.ts
//
// Contrato somente leitura do estado de ativação para o ADMIN (prepara UI e
// runbook sem ativar nada): kill switch global + flag da organização +
// catálogo de escopos + resumos de chaves legadas, expiração e sem uso, tudo
// escopado à org da sessão. Não existe endpoint para LIGAR as travas aqui — ativação é
// decisão/lote separado; a flag por org é administrada pela rota genérica
// /api/feature-flags e o kill switch é env do operador.

import {
  API_KEY_ACCESS_FLAG_KEY,
  isApiKeyAccessEnabledForOrganization,
  isApiKeyAccessGloballyEnabled,
} from './apiKey.activation.js';
import {
  API_KEY_SCOPES,
  RESERVED_API_KEY_SCOPES,
  type ApiKeyLegacySummary,
  type ApiKeyScope,
  classifyApiKeyScopes,
  isGrantableApiKeyScope,
  summarizeLegacyApiKeys,
} from './apiKey.scopes.js';
import {
  type ApiKeyDeniedSummary,
  type ApiKeyLifecycleSummary,
  type ApiKeyRecentActivity,
  type ApiKeyWriteSummary,
  summarizeApiKeyRecentActivity,
} from './apiKey.audit.js';
import { listApiKeys } from './apiKey.service.js';

/** Janela do aviso de expiração próxima exibido ao ADMIN. */
export const API_KEY_EXPIRING_SOON_WINDOW_DAYS = 30;

export interface ApiKeyExpirationSummary {
  /** Janela, em dias, da contagem `expiringSoon`. */
  windowDays: number;
  /** Chaves não revogadas que expiram dentro da janela (limite incluso). */
  expiringSoon: number;
  /** Chaves já expiradas e ainda não revogadas. */
  expired: number;
}

interface ApiKeyExpirationFields {
  expiresAt?: Date | string | null;
  revokedAt?: Date | string | null;
}

/**
 * Contagens de expiração só da lista recebida (já escopada à org pela
 * listagem existente). Revogada não conta em nenhuma das duas: a rotação
 * dela já foi concluída. Sem nome nem segredo — só contagens.
 */
export function summarizeApiKeyExpiration(
  keys: ReadonlyArray<ApiKeyExpirationFields>,
  now: Date = new Date(),
): ApiKeyExpirationSummary {
  const windowEnd = now.getTime() + API_KEY_EXPIRING_SOON_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  let expiringSoon = 0;
  let expired = 0;
  for (const key of keys) {
    if (key.revokedAt || !key.expiresAt) continue;
    const expiresAt = new Date(key.expiresAt).getTime();
    if (Number.isNaN(expiresAt)) continue;
    // Mesmo critério da verificação: expirada quando expiresAt <= agora.
    if (expiresAt <= now.getTime()) expired += 1;
    else if (expiresAt <= windowEnd) expiringSoon += 1;
  }
  return { windowDays: API_KEY_EXPIRING_SOON_WINDOW_DAYS, expiringSoon, expired };
}

/** Janela do aviso de chave sem uso recente exibido ao ADMIN. */
export const API_KEY_STALE_USAGE_WINDOW_DAYS = 90;

export interface ApiKeyUsageSummary {
  /** Janela, em dias, das contagens de sem uso recente. */
  windowDays: number;
  /**
   * Chaves utilizáveis nunca usadas e criadas há mais da janela — chave
   * nova ainda sem uso não conta (não é problema ainda).
   */
  neverUsed: number;
  /** Chaves utilizáveis cujo último uso é anterior à janela. */
  stale: number;
}

interface ApiKeyUsageFields extends ApiKeyExpirationFields {
  scopes: string[];
  createdAt?: Date | string | null;
  lastUsedAt?: Date | string | null;
}

function validTime(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * Contagens de sem uso recente só da lista recebida (já escopada à org).
 * Só chaves utilizáveis contam — não revogadas, não expiradas e não legadas
 * inertes (reusa classifyApiKeyScopes): chave esquecida que já não concede
 * acesso não precisa de revisão, e a revogação nunca é automática.
 * Limite estrito: exatamente na janela ainda não conta. Data inválida não
 * finge uso nem criação. Só contagens, sem nome nem segredo.
 */
export function summarizeApiKeyUsage(
  keys: ReadonlyArray<ApiKeyUsageFields>,
  now: Date = new Date(),
): ApiKeyUsageSummary {
  const cutoff = now.getTime() - API_KEY_STALE_USAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  let neverUsed = 0;
  let stale = 0;
  for (const key of keys) {
    if (key.revokedAt || classifyApiKeyScopes(key.scopes).legacyInert) continue;
    const expiresAt = validTime(key.expiresAt);
    // Mesmo critério da verificação: expirada quando expiresAt <= agora.
    if (expiresAt !== null && expiresAt <= now.getTime()) continue;
    if (key.lastUsedAt) {
      const lastUsedAt = validTime(key.lastUsedAt);
      if (lastUsedAt !== null && lastUsedAt < cutoff) stale += 1;
    } else {
      const createdAt = validTime(key.createdAt);
      if (createdAt !== null && createdAt < cutoff) neverUsed += 1;
    }
  }
  return { windowDays: API_KEY_STALE_USAGE_WINDOW_DAYS, neverUsed, stale };
}

export interface ApiKeyScopeSummary {
  /** Chaves utilizáveis: não revogadas, não expiradas, não legadas inertes. */
  usableKeys: number;
  /**
   * Por escopo concedível, quantas chaves utilizáveis o possuem — chave com
   * dois escopos conta nos dois, então a soma pode passar de `usableKeys`.
   * O reservado `webhooks:manage` fica fora da contagem: não é concedível
   * e contá-lo sugeriria uma superfície que não existe.
   */
  byScope: Record<ApiKeyScope, number>;
  /**
   * Criação (ISO) da chave utilizável mais antiga da organização, ou null
   * sem chave utilizável com data de criação válida — data inválida é
   * ignorada, sem fingir idade. Sem nome, id nem segredo.
   */
  oldestUsableCreatedAt: string | null;
}

/**
 * Contagens por escopo só da lista recebida (já escopada à org pela
 * listagem existente). Mesma semântica de utilizável do sem uso recente:
 * revogada, expirada (expiresAt <= agora) e legada inerte não contam.
 * Chave mista (válido + inválido/reservado) conta só nos escopos
 * concedíveis que carrega; duplicado gravado conta uma vez. A criação
 * mais antiga entre as utilizáveis acompanha as contagens (data inválida
 * ignorada; null sem utilizável datada). Sem nome, id nem segredo.
 */
export function summarizeApiKeyScopes(
  keys: ReadonlyArray<ApiKeyUsageFields>,
  now: Date = new Date(),
): ApiKeyScopeSummary {
  const byScope = Object.fromEntries(API_KEY_SCOPES.map((scope) => [scope, 0])) as Record<
    ApiKeyScope,
    number
  >;
  let usableKeys = 0;
  let oldestUsableCreatedAt: number | null = null;
  for (const key of keys) {
    if (key.revokedAt || classifyApiKeyScopes(key.scopes).legacyInert) continue;
    const expiresAt = validTime(key.expiresAt);
    if (expiresAt !== null && expiresAt <= now.getTime()) continue;
    usableKeys += 1;
    const createdAt = validTime(key.createdAt);
    if (
      createdAt !== null &&
      (oldestUsableCreatedAt === null || createdAt < oldestUsableCreatedAt)
    ) {
      oldestUsableCreatedAt = createdAt;
    }
    for (const scope of new Set(key.scopes)) {
      if (isGrantableApiKeyScope(scope)) byScope[scope] += 1;
    }
  }
  return {
    usableKeys,
    byScope,
    oldestUsableCreatedAt:
      oldestUsableCreatedAt === null ? null : new Date(oldestUsableCreatedAt).toISOString(),
  };
}

export interface ApiKeyActivationStatus {
  /**
   * Instante (ISO) em que este status foi gerado — o mesmo relógio
   * injetável que alimenta todas as janelas dos resumos, para o ADMIN
   * saber de quando é a fotografia exibida.
   */
  generatedAt: string;
  /** Kill switch global do operador (env API_KEY_ACCESS_ENABLED). */
  globalKillSwitchEnabled: boolean;
  /** Feature flag API_KEY_ACCESS_ENABLED resolvida para esta organização. */
  organizationFlagEnabled: boolean;
  /** Acesso efetivo: só com as duas travas ligadas. */
  effectiveEnabled: boolean;
  /** Chave da flag por organização (administrada em /api/feature-flags). */
  organizationFlagKey: string;
  scopes: {
    /** Escopos concedíveis a uma chave hoje. */
    grantable: string[];
    /** Nomes reservados, ainda não concedíveis (ex.: webhooks:manage). */
    reserved: string[];
  };
  /** Resumo de chaves legadas inertes só desta organização. */
  legacySummary: ApiKeyLegacySummary;
  /** Contagens de expiração (próxima/expirada) só desta organização. */
  expirationSummary: ApiKeyExpirationSummary;
  /** Contagens de chaves utilizáveis sem uso recente só desta organização. */
  usageSummary: ApiKeyUsageSummary;
  /** Negações recentes (7 dias) por motivo interno, só desta organização. */
  deniedSummary: ApiKeyDeniedSummary;
  /** Escritas recentes (7 dias) por escopo, só desta organização. */
  writeSummary: ApiKeyWriteSummary;
  /** Chaves utilizáveis por escopo concedível, só desta organização. */
  scopeSummary: ApiKeyScopeSummary;
  /** Criações/revogações recentes (7 dias), só desta organização. */
  lifecycleSummary: ApiKeyLifecycleSummary;
}

export interface ApiKeyActivationStatusDeps {
  env?: NodeJS.ProcessEnv;
  isOrganizationEnabled?: (organizationId: string) => Promise<boolean>;
  listKeys?: (organizationId: string) => Promise<ReadonlyArray<ApiKeyUsageFields>>;
  /** Relógio injetável para as janelas de expiração/uso (testes determinísticos). */
  now?: () => Date;
  recentActivity?: (organizationId: string, now: Date) => Promise<ApiKeyRecentActivity>;
}

export async function getApiKeyActivationStatus(
  organizationId: string,
  deps: ApiKeyActivationStatusDeps = {},
): Promise<ApiKeyActivationStatus> {
  const globalKillSwitchEnabled = isApiKeyAccessGloballyEnabled(deps.env);
  const now = deps.now?.() ?? new Date();
  const [organizationFlagEnabled, keys, recentActivity] = await Promise.all([
    (deps.isOrganizationEnabled ?? isApiKeyAccessEnabledForOrganization)(organizationId),
    (deps.listKeys ?? listApiKeys)(organizationId),
    (deps.recentActivity ?? summarizeApiKeyRecentActivity)(organizationId, now),
  ]);
  return {
    // Mesmo `now` das janelas e da consulta de atividade recente.
    generatedAt: now.toISOString(),
    globalKillSwitchEnabled,
    organizationFlagEnabled,
    effectiveEnabled: globalKillSwitchEnabled && organizationFlagEnabled,
    organizationFlagKey: API_KEY_ACCESS_FLAG_KEY,
    scopes: {
      grantable: [...API_KEY_SCOPES],
      reserved: [...RESERVED_API_KEY_SCOPES],
    },
    legacySummary: summarizeLegacyApiKeys(keys),
    expirationSummary: summarizeApiKeyExpiration(keys, now),
    usageSummary: summarizeApiKeyUsage(keys, now),
    deniedSummary: recentActivity.deniedSummary,
    writeSummary: recentActivity.writeSummary,
    scopeSummary: summarizeApiKeyScopes(keys, now),
    lifecycleSummary: recentActivity.lifecycleSummary,
  };
}

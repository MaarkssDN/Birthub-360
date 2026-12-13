// src/features/api-keys/apiKey.status.ts
//
// Contrato somente leitura do estado de ativação para o ADMIN (prepara UI e
// runbook sem ativar nada): kill switch global + flag da organização +
// catálogo de escopos + resumos de chaves legadas e de expiração, tudo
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
  summarizeLegacyApiKeys,
} from './apiKey.scopes.js';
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

export interface ApiKeyActivationStatus {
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
}

export interface ApiKeyActivationStatusDeps {
  env?: NodeJS.ProcessEnv;
  isOrganizationEnabled?: (organizationId: string) => Promise<boolean>;
  listKeys?: (
    organizationId: string,
  ) => Promise<ReadonlyArray<{ scopes: string[] } & ApiKeyExpirationFields>>;
  /** Relógio injetável para a janela de expiração (testes determinísticos). */
  now?: () => Date;
}

export async function getApiKeyActivationStatus(
  organizationId: string,
  deps: ApiKeyActivationStatusDeps = {},
): Promise<ApiKeyActivationStatus> {
  const globalKillSwitchEnabled = isApiKeyAccessGloballyEnabled(deps.env);
  const [organizationFlagEnabled, keys] = await Promise.all([
    (deps.isOrganizationEnabled ?? isApiKeyAccessEnabledForOrganization)(organizationId),
    (deps.listKeys ?? listApiKeys)(organizationId),
  ]);
  return {
    globalKillSwitchEnabled,
    organizationFlagEnabled,
    effectiveEnabled: globalKillSwitchEnabled && organizationFlagEnabled,
    organizationFlagKey: API_KEY_ACCESS_FLAG_KEY,
    scopes: {
      grantable: [...API_KEY_SCOPES],
      reserved: [...RESERVED_API_KEY_SCOPES],
    },
    legacySummary: summarizeLegacyApiKeys(keys),
    expirationSummary: summarizeApiKeyExpiration(keys, deps.now?.() ?? new Date()),
  };
}

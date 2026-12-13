// src/features/api-keys/apiKey.status.ts
//
// Contrato somente leitura do estado de ativação para o ADMIN (prepara UI e
// runbook sem ativar nada): kill switch global + flag da organização +
// catálogo de escopos + resumo de chaves legadas, tudo escopado à org da
// sessão. Não existe endpoint para LIGAR as travas aqui — ativação é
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
}

export interface ApiKeyActivationStatusDeps {
  env?: NodeJS.ProcessEnv;
  isOrganizationEnabled?: (organizationId: string) => Promise<boolean>;
  listKeys?: (organizationId: string) => Promise<ReadonlyArray<{ scopes: string[] }>>;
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
  };
}

// src/features/api-keys/apiKey.activation.ts
//
// Ativação controlada do acesso por API key (spec do Ciro 20,
// preparacao/20-apikeyauth-escopos-r25.md, pré-condição 4): duas travas,
// ambas desligadas por padrão (fail-closed) —
//   1. kill switch global do operador: env API_KEY_ACCESS_ENABLED=true
//      (declarada em src/config/env.ts; lida de process.env aqui para o
//      middleware não acoplar no boot/validação completa de env);
//   2. habilitação por organização: feature flag API_KEY_ACCESS_ENABLED
//      (catálogo em feature-flags/domain/FeatureFlag.ts, default false;
//      ADMIN liga só o override da própria org).
// Desligar qualquer trava nega toda chave sem apagar nada.

import { container } from '../../shared/di/container.js';

/**
 * Porta estrutural da flag por organização. A implementação real
 * (PrismaFeatureFlagRepository, feature feature-flags) é registrada no
 * container pela raiz de composição (src/shared/di/setup.ts) — importar a
 * infra de outra feature aqui violaria no-cross-feature-imports.
 */
interface FeatureFlagOverridePort {
  findByKeyWithOrganizationOverride(
    key: string,
    organizationId: string,
  ): Promise<{
    enabled: boolean;
    organizationOverride: { enabled: boolean } | null;
  } | null>;
}

export const API_KEY_ACCESS_FLAG_KEY = 'API_KEY_ACCESS_ENABLED';

export function isApiKeyAccessGloballyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.API_KEY_ACCESS_ENABLED === 'true';
}

/** Override da org vence; sem override vale o default global da flag (false). */
export async function isApiKeyAccessEnabledForOrganization(
  organizationId: string,
): Promise<boolean> {
  const flag = await container
    .resolve<FeatureFlagOverridePort>('FeatureFlagRepository')
    .findByKeyWithOrganizationOverride(API_KEY_ACCESS_FLAG_KEY, organizationId);
  if (!flag) return false;
  return flag.organizationOverride ? flag.organizationOverride.enabled : flag.enabled;
}

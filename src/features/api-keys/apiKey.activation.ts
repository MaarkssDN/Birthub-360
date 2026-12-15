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
//
// Terceira trava, só de ESCRITA (aprovada pelo Marcelo em 2026-12-15):
// kill switch global do operador API_KEY_WRITE_ENABLED=true (declarada em
// src/config/env.ts, default false). Escrita em /api/v1 exige as duas travas
// de acesso E esta; a leitura não a consulta. Ligá-la é decisão separada.

import { PrismaFeatureFlagRepository } from '../feature-flags/infra/PrismaFeatureFlagRepository.js';

export const API_KEY_ACCESS_FLAG_KEY = 'API_KEY_ACCESS_ENABLED';

export function isApiKeyAccessGloballyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.API_KEY_ACCESS_ENABLED === 'true';
}

const featureFlagRepository = new PrismaFeatureFlagRepository();

/** Override da org vence; sem override vale o default global da flag (false). */
export async function isApiKeyAccessEnabledForOrganization(
  organizationId: string,
): Promise<boolean> {
  const flag = await featureFlagRepository.findByKeyWithOrganizationOverride(
    API_KEY_ACCESS_FLAG_KEY,
    organizationId,
  );
  if (!flag) return false;
  return flag.organizationOverride ? flag.organizationOverride.enabled : flag.enabled;
}

/** Terceira trava (só escrita): ligada apenas com API_KEY_WRITE_ENABLED exatamente 'true'. */
export function isApiKeyWriteGloballyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.API_KEY_WRITE_ENABLED === 'true';
}

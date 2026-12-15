// src/features/api-keys/apiKey.scopes.ts
//
// Catálogo versionado de escopos de API key de tenant (lote A3, decisão de
// Marcelo em 2026-12-12): escopos são explícitos — lista vazia não dá acesso
// e curinga '*' é proibido. Escopo fora do catálogo não é concedível;
// `webhooks:manage` fica reservado até existir a superfície de webhooks
// (spec do Ciro, preparacao/20-apikeyauth-escopos-r25.md).

export const API_KEY_SCOPES = [
  'leads:read',
  'leads:write',
  'contacts:read',
  'deals:read',
  'deals:write',
  'reports:read',
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Reservados: nome conhecido, mas ainda não concedível a nenhuma chave. */
export const RESERVED_API_KEY_SCOPES = ['webhooks:manage'] as const;

export function isGrantableApiKeyScope(scope: string): scope is ApiKeyScope {
  return (API_KEY_SCOPES as readonly string[]).includes(scope);
}

export class InvalidApiKeyScopeError extends Error {
  constructor(scopes: string[]) {
    super(
      scopes.length === 0
        ? 'API key exige ao menos um escopo explícito.'
        : `Escopo de API key inválido ou não concedível: ${scopes.join(', ')}.`,
    );
    this.name = 'InvalidApiKeyScopeError';
  }
}

/**
 * Valida e normaliza os escopos pedidos na criação: exige ≥1 escopo do
 * catálogo, rejeita curinga/desconhecido/reservado e remove duplicados.
 */
export function validateApiKeyScopes(scopes: string[]): ApiKeyScope[] {
  const unique = [...new Set(scopes.map((s) => s.trim()))];
  const invalid = unique.filter((s) => !isGrantableApiKeyScope(s));
  if (unique.length === 0 || invalid.length > 0) {
    throw new InvalidApiKeyScopeError(invalid);
  }
  return unique as ApiKeyScope[];
}

/**
 * Uma chave só concede o escopo explícito que carrega. Lista vazia, curinga
 * legado gravado no banco e escopo fora do catálogo negam — fail-closed.
 */
export function apiKeyScopesGrant(scopes: string[], requiredScope: string): boolean {
  if (!isGrantableApiKeyScope(requiredScope)) return false;
  return scopes.includes(requiredScope);
}

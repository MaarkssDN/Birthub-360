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

export type ApiKeyLegacyReason = 'empty' | 'wildcard' | 'no_grantable_scope';

export interface ApiKeyLegacyClassification {
  /** Chave legada inerte: nenhum escopo gravado concede acesso (A3). */
  legacyInert: boolean;
  legacyReason: ApiKeyLegacyReason | null;
  /** Escopos gravados fora do catálogo concedível (curinga/desconhecido/reservado). */
  invalidScopes: string[];
}

/**
 * Classifica os escopos gravados de uma chave existente para o relatório ao
 * ADMIN (spec L1.3). Semântica da mista (válido + inválido): NÃO é inerte —
 * o escopo válido continua concedendo (fail-closed é por escopo, A3) e o
 * inválido simplesmente não concede nada; ele é listado em `invalidScopes`
 * para o ADMIN revogar/recriar se quiser limpar. Inerte é só quem não tem
 * nenhum escopo concedível: lista vazia, só curinga ou só
 * desconhecidos/reservados.
 */
export function classifyApiKeyScopes(scopes: string[]): ApiKeyLegacyClassification {
  const invalidScopes = [...new Set(scopes.filter((s) => !isGrantableApiKeyScope(s)))];
  const hasGrantable = scopes.some((s) => isGrantableApiKeyScope(s));
  if (hasGrantable) return { legacyInert: false, legacyReason: null, invalidScopes };
  const legacyReason: ApiKeyLegacyReason =
    scopes.length === 0 ? 'empty' : scopes.includes('*') ? 'wildcard' : 'no_grantable_scope';
  return { legacyInert: true, legacyReason, invalidScopes };
}

export interface ApiKeyLegacySummary {
  total: number;
  legacyInert: number;
  /** Chaves revogadas (revokedAt não nulo) da organização; só contagem. */
  revoked: number;
}

/** Resumo das chaves de UMA organização (a lista já vem escopada por org). */
export function summarizeLegacyApiKeys(
  keys: ReadonlyArray<{ scopes: string[]; revokedAt?: Date | string | null }>,
): ApiKeyLegacySummary {
  return {
    total: keys.length,
    legacyInert: keys.filter((k) => classifyApiKeyScopes(k.scopes).legacyInert).length,
    revoked: keys.filter((k) => Boolean(k.revokedAt)).length,
  };
}

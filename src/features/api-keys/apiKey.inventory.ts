// src/features/api-keys/apiKey.inventory.ts
//
// Inventário SOMENTE LEITURA de chaves de API existentes, por organização e
// por escopo (G4 Silas, ressalva R1: "inventário de chaves existentes antes de
// ativar, como já registrado no A3; ativação é lote próprio").
//
// Função pura: recebe metadados já exportados (sem hash, sem nome, sem chave
// bruta) e devolve só contagens. Não conecta em banco, não grava, não liga
// nenhuma trava e não importa Prisma — por isso roda offline (ver
// scripts/api-keys/inventory.ts) e em teste com dados sintéticos. O inventário
// do ambiente REAL é decisão/execução do Marcelo (dado real); ver
// docs/api/GUIA-API-V1.md, "Pré-condição da ativação".
//
// Mesmas semânticas de apiKey.status.ts (legada inerte, utilizável, expirada
// quando expiresAt <= agora, revogada fora das utilizáveis); a equivalência é
// travada em teste (apiKey.inventory.unit.test.ts).

import {
  API_KEY_SCOPES,
  type ApiKeyLegacyReason,
  type ApiKeyScope,
  classifyApiKeyScopes,
  isGrantableApiKeyScope,
} from './apiKey.scopes.js';

export interface ApiKeyInventoryInput {
  id?: string;
  organizationId: string;
  /** Json do banco: aceita qualquer coisa; só array de strings conta como escopos. */
  scopes: unknown;
  expiresAt?: Date | string | null;
  revokedAt?: Date | string | null;
}

export interface ApiKeyInventoryCounts {
  totalKeys: number;
  revoked: number;
  /** Não revogadas com expiresAt <= agora. */
  expired: number;
  /** Sem nenhum escopo concedível (vazia, curinga, só desconhecido/reservado). */
  legacyInert: number;
  legacyByReason: Record<ApiKeyLegacyReason, number>;
  /** Com ao menos um escopo gravado fora do catálogo concedível. */
  withInvalidScopes: number;
  /** Não revogadas, não expiradas e não legadas inertes: as que passam a valer ao ativar. */
  usable: number;
  /** Utilizáveis por escopo concedível (multi-escopo conta em cada um). */
  usableByScope: Record<ApiKeyScope, number>;
  /** Utilizáveis que carregam ao menos um escopo *:write — ganhariam escrita ao ativar. */
  usableWithWriteScope: number;
}

export interface ApiKeyInventory {
  generatedAt: string;
  /** Somente leitura: este inventário não liga nenhuma trava. */
  activates: false;
  totals: ApiKeyInventoryCounts;
  organizations: Array<{ organizationId: string } & ApiKeyInventoryCounts>;
}

const SECRET_FIELD_NAMES = ['keyHash', 'hash', 'key', 'rawKey', 'secret', 'token'];

/**
 * Recusa registros com campo de segredo: o inventário trabalha só com
 * metadados. Devolve os nomes de campo encontrados (vazio = ok).
 */
export function findSecretFieldsInInventoryInput(records: ReadonlyArray<object>): string[] {
  const found = new Set<string>();
  for (const record of records) {
    for (const field of SECRET_FIELD_NAMES) {
      if (field in record) found.add(field);
    }
  }
  return [...found];
}

function emptyCounts(): ApiKeyInventoryCounts {
  return {
    totalKeys: 0,
    revoked: 0,
    expired: 0,
    legacyInert: 0,
    legacyByReason: { empty: 0, wildcard: 0, no_grantable_scope: 0 },
    withInvalidScopes: 0,
    usable: 0,
    usableByScope: Object.fromEntries(API_KEY_SCOPES.map((s) => [s, 0])) as Record<
      ApiKeyScope,
      number
    >,
    usableWithWriteScope: 0,
  };
}

function toScopes(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : [];
}

function timeOf(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function addKey(counts: ApiKeyInventoryCounts, key: ApiKeyInventoryInput, now: number): void {
  const scopes = toScopes(key.scopes);
  const classification = classifyApiKeyScopes(scopes);
  counts.totalKeys += 1;
  if (classification.invalidScopes.length > 0) counts.withInvalidScopes += 1;
  if (classification.legacyInert && classification.legacyReason) {
    counts.legacyInert += 1;
    counts.legacyByReason[classification.legacyReason] += 1;
  }
  if (key.revokedAt) {
    counts.revoked += 1;
    return;
  }
  const expiresAt = timeOf(key.expiresAt);
  if (expiresAt !== null && expiresAt <= now) {
    counts.expired += 1;
    return;
  }
  if (classification.legacyInert) return;
  counts.usable += 1;
  const granted = new Set(scopes.filter(isGrantableApiKeyScope));
  for (const scope of granted) counts.usableByScope[scope] += 1;
  if ([...granted].some((scope) => scope.endsWith(':write'))) counts.usableWithWriteScope += 1;
}

function mergeCounts(into: ApiKeyInventoryCounts, from: ApiKeyInventoryCounts): void {
  into.totalKeys += from.totalKeys;
  into.revoked += from.revoked;
  into.expired += from.expired;
  into.legacyInert += from.legacyInert;
  for (const reason of Object.keys(from.legacyByReason) as ApiKeyLegacyReason[]) {
    into.legacyByReason[reason] += from.legacyByReason[reason];
  }
  into.withInvalidScopes += from.withInvalidScopes;
  into.usable += from.usable;
  for (const scope of API_KEY_SCOPES) into.usableByScope[scope] += from.usableByScope[scope];
  into.usableWithWriteScope += from.usableWithWriteScope;
}

export function buildApiKeyInventory(
  keys: ReadonlyArray<ApiKeyInventoryInput>,
  now: Date = new Date(),
): ApiKeyInventory {
  const byOrg = new Map<string, ApiKeyInventoryCounts>();
  for (const key of keys) {
    const counts = byOrg.get(key.organizationId) ?? emptyCounts();
    addKey(counts, key, now.getTime());
    byOrg.set(key.organizationId, counts);
  }
  const organizations = [...byOrg.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([organizationId, counts]) => ({ organizationId, ...counts }));
  const totals = emptyCounts();
  for (const org of organizations) mergeCounts(totals, org);
  return { generatedAt: now.toISOString(), activates: false, totals, organizations };
}

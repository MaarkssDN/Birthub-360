// src/features/api-keys/apiKey.service.ts
//
// Gestão de API Keys de tenant (DEM-20261113-002 / MEL-07).
// A chave bruta (`bhk_...`) é mostrada UMA vez na criação; no banco fica só o
// hash SHA-256. Escopos são strings livres (`crm:read`, `export`, ...) —
// a verificação por escopo é feita no middleware que consumir a chave.

import { createHash, randomBytes } from 'node:crypto';
import { requestContext } from '../../lib/async-context.js';
import { prisma } from '../../lib/prisma.js';

const KEY_PREFIX = 'bhk_';
const KEY_BYTES = 32;

export interface ApiKeyPublic {
  id: string;
  name: string;
  scopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

// ONDA-029-T02: CodeQL js/insufficient-password-hash é falso positivo aqui — a chave
// é um token de 32 bytes aleatórios (KEY_BYTES), não uma senha de baixa entropia;
// SHA-256 sem salt é a prática correta para lookup por hash de segredos de alta entropia
// (mesmo padrão de API keys da indústria). Adicionar salt/bcrypt não aumentaria a
// segurança e impediria o lookup determinístico por hash.
function hashKey(raw: string): string {
  // codeql[js/insufficient-password-hash] token de 32 bytes aleatórios, não senha (ver nota acima)
  return createHash('sha256').update(raw).digest('hex');
}

function parseScopes(scopes: unknown): string[] {
  return Array.isArray(scopes) ? scopes.filter((s): s is string => typeof s === 'string') : [];
}

export async function createApiKey(input: {
  organizationId: string;
  createdByUserId: string;
  name: string;
  scopes: string[];
  expiresInDays?: number | null;
}): Promise<{ key: ApiKeyPublic; rawKey: string }> {
  // FIX-AUTH-3-20261215 (Nera 96): fail-closed — chave sem escopo não nasce mais.
  // Antes scopes=[] era aceito e apiKeyMatchesScope tratava vazio como acesso total.
  const scopes = input.scopes.map((s) => s.trim()).filter(Boolean);
  if (scopes.length === 0) {
    throw new Error('API key exige ao menos um escopo (use "*" explicitamente para acesso total).');
  }
  const rawKey = `${KEY_PREFIX}${randomBytes(KEY_BYTES).toString('base64url')}`;
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;
  const row = await prisma.aPIKey.create({
    data: {
      organizationId: input.organizationId,
      keyHash: hashKey(rawKey),
      name: input.name,
      scopes,
      createdByUserId: input.createdByUserId,
      expiresAt,
    },
  });
  return {
    rawKey,
    key: {
      id: row.id,
      name: row.name,
      scopes: parseScopes(row.scopes),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    },
  };
}

export async function listApiKeys(organizationId: string): Promise<ApiKeyPublic[]> {
  const rows = await prisma.aPIKey.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    scopes: parseScopes(row.scopes),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  }));
}

export async function revokeApiKey(organizationId: string, id: string): Promise<boolean> {
  const result = await prisma.aPIKey.updateMany({
    where: { id, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

export interface VerifiedApiKey {
  id: string;
  organizationId: string;
  scopes: string[];
}

/**
 * Verifica uma chave bruta. Retorna null para chave inexistente, revogada ou
 * expirada — nunca distingue o motivo para o cliente (anti-enumeração).
 */
export async function verifyApiKey(rawKey: string): Promise<VerifiedApiKey | null> {
  if (!rawKey.startsWith(KEY_PREFIX)) return null;
  const digest = hashKey(rawKey);
  const row = await prisma.aPIKey.findUnique({ where: { keyHash: digest } });
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;

  // lastUsedAt é telemetria, não pode derrubar a autenticação — update
  // fire-and-forget com throttle simples (só grava se >5min desde a última).
  const stale = !row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 5 * 60 * 1000;
  if (stale) {
    requestContext
      .run({ tenantId: row.organizationId }, () =>
        prisma.aPIKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }),
      )
      .catch(() => undefined);
  }

  return {
    id: row.id,
    organizationId: row.organizationId,
    scopes: parseScopes(row.scopes),
  };
}

export function apiKeyMatchesScope(key: VerifiedApiKey, scope: string): boolean {
  // FIX-AUTH-3-20261215 (Nera 96): fail-closed — lista vazia NÃO satisfaz escopo algum
  // (antes era acesso total "legado", inclusive para scopes corrompidos que parseScopes
  // reduz a []). Acesso total só com '*' explícito. Chaves legadas sem escopo precisam
  // ser reemitidas com escopo — apiKeyAuth ainda não está montado em rota de produção.
  return key.scopes.includes('*') || key.scopes.includes(scope);
}

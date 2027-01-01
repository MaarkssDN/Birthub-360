// src/features/api-keys/apiKey.service.ts
//
// Gestão de API Keys de tenant (DEM-20261113-002 / MEL-07).
// A chave bruta (`bhk_...`) é mostrada UMA vez na criação; no banco fica só o
// hash SHA-256. Escopos vêm do catálogo versionado em apiKey.scopes.ts —
// lista vazia não dá acesso e curinga '*' é proibido (lote A3, 2026-12-12).

import { createHash, randomBytes } from 'node:crypto';
import { requestContext } from '../../lib/async-context.js';
import { prisma } from '../../lib/prisma.js';
import {
  type ApiKeyLegacyReason,
  apiKeyScopesGrant,
  classifyApiKeyScopes,
  validateApiKeyScopes,
} from './apiKey.scopes.js';

const KEY_PREFIX = 'bhk_';
const KEY_BYTES = 32;

export interface ApiKeyPublic {
  id: string;
  name: string;
  scopes: string[];
  /** Chave legada inerte: nenhum escopo gravado concede acesso (spec L1.3). */
  legacyInert: boolean;
  legacyReason: ApiKeyLegacyReason | null;
  /** Escopos gravados fora do catálogo concedível (não concedem nada). */
  invalidScopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

function toPublic(row: {
  id: string;
  name: string;
  scopes: unknown;
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}): ApiKeyPublic {
  const scopes = parseScopes(row.scopes);
  return {
    id: row.id,
    name: row.name,
    scopes,
    ...classifyApiKeyScopes(scopes),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  };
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
  // Defesa em profundidade: a rota já valida com zod, mas nenhum chamador
  // interno cria chave sem escopo explícito do catálogo.
  const scopes = validateApiKeyScopes(input.scopes);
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
  return { rawKey, key: toPublic(row) };
}

export async function listApiKeys(organizationId: string): Promise<ApiKeyPublic[]> {
  const rows = await prisma.aPIKey.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toPublic);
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
export type ApiKeyDenialReason = 'not_found' | 'revoked' | 'expired';

export interface ApiKeyVerification {
  key: VerifiedApiKey | null;
  /** Motivo interno da negação (auditoria) — nunca exposto ao cliente. */
  denialReason?: ApiKeyDenialReason;
  /** Identidade da chave negada quando ela existe (revogada/expirada). */
  deniedKey?: { id: string; organizationId: string };
}

/**
 * Como verifyApiKey, mas distingue o motivo da negação para a trilha de
 * auditoria interna. A resposta ao cliente continua única (anti-enumeração).
 */
export async function verifyApiKeyDetailed(rawKey: string): Promise<ApiKeyVerification> {
  if (!rawKey.startsWith(KEY_PREFIX)) return { key: null, denialReason: 'not_found' };
  const digest = hashKey(rawKey);
  const row = await prisma.aPIKey.findUnique({ where: { keyHash: digest } });
  if (!row) return { key: null, denialReason: 'not_found' };
  if (row.revokedAt) {
    return {
      key: null,
      denialReason: 'revoked',
      deniedKey: { id: row.id, organizationId: row.organizationId },
    };
  }
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    return {
      key: null,
      denialReason: 'expired',
      deniedKey: { id: row.id, organizationId: row.organizationId },
    };
  }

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
    key: {
      id: row.id,
      organizationId: row.organizationId,
      scopes: parseScopes(row.scopes),
    },
  };
}

export async function verifyApiKey(rawKey: string): Promise<VerifiedApiKey | null> {
  return (await verifyApiKeyDetailed(rawKey)).key;
}

export function apiKeyMatchesScope(key: VerifiedApiKey, scope: string): boolean {
  // Só escopo explícito do catálogo concede. Chave legada sem escopo ou com
  // '*' gravado fica inerte (não apagada) até o ADMIN recriá-la com escopos.
  return apiKeyScopesGrant(key.scopes, scope);
}

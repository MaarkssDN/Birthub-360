// src/features/api-keys/apiKey.middleware.ts
//
// Autenticação por API key (DEM-20261113-002 / MEL-07), superfície /api/v1
// (spec do Ciro 20, preparacao/20-apikeyauth-escopos-r25.md, lotes L1+L2).
// Aceita `Authorization: Bearer bhk_...` ou `x-api-key: bhk_...`.
// Em sucesso, popula req.user com um principal sintético do tenant para que
// requireTenant/getTenantPrisma funcionem sem mudança — role 'API' não passa
// em requireRole, então chaves só alcançam rotas v1 com escopo declarado.
//
// Ordem das travas (fail-closed): kill switch global → chave válida
// (existente, não revogada, não expirada) → flag da organização → escopo →
// rate limit por chave e por organização. Negação de chave identificável
// (revogada/expirada/flag/escopo) grava AuditLog API_KEY_ACCESS_DENIED;
// chave ausente/inexistente não tem tenant atribuível e fica só no log.
// A resposta ao cliente nunca distingue revogada de expirada/inexistente.

import type { NextFunction, Request, Response } from 'express';
import { AuditService } from '../../lib/audit/audit.service.js';
import { logger } from '../../lib/logger.js';
import { requestContext } from '../../lib/async-context.js';
import { logger } from '../../lib/logger.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import {
  isApiKeyAccessEnabledForOrganization,
  isApiKeyAccessGloballyEnabled,
} from './apiKey.activation.js';
import { type ApiKeyScope, isGrantableApiKeyScope } from './apiKey.scopes.js';
import {
  type ApiKeyVerification,
  apiKeyMatchesScope,
  verifyApiKeyDetailed,
} from './apiKey.service.js';

export interface ApiKeyRateLimitOptions {
  windowMs: number;
  /** Teto por chave na janela. */
  maxPerKey: number;
  /** Teto por organização na janela (soma de todas as chaves da org). */
  maxPerOrganization: number;
}

export interface ApiKeyAuthDeps {
  verify: (rawKey: string) => Promise<ApiKeyVerification>;
  isGloballyEnabled: () => boolean;
  isEnabledForOrganization: (organizationId: string) => Promise<boolean>;
  auditDenied: (params: {
    apiKeyId: string;
    organizationId: string;
    reason: string;
    requiredScope?: string;
    route: string;
    status: number;
    ipAddress?: string;
  }) => Promise<void>;
  rateLimit: ApiKeyRateLimitOptions;
  now: () => number;
}

const DEFAULT_RATE_LIMIT: ApiKeyRateLimitOptions = {
  windowMs: 60_000,
  maxPerKey: 300,
  maxPerOrganization: 1_000,
};

async function auditDeniedDefault(params: {
  apiKeyId: string;
  organizationId: string;
  reason: string;
  requiredScope?: string;
  route: string;
  status: number;
  ipAddress?: string;
}): Promise<void> {
  // AuditLog tem RLS por tenant: reabre o contexto da org da chave, mesmo
  // padrão de auditAccessMiddleware.
  await requestContext.run({ tenantId: params.organizationId }, () =>
    AuditService.log({
      action: 'API_KEY_ACCESS_DENIED',
      entity: 'APIKey',
      entityId: params.apiKeyId,
      actorId: `apikey:${params.apiKeyId}`,
      tenantId: params.organizationId,
      ipAddress: params.ipAddress,
      afterState: {
        reason: params.reason,
        requiredScope: params.requiredScope,
        route: params.route,
        status: params.status,
      },
    }),
  );
}

const defaultDeps: ApiKeyAuthDeps = {
  verify: verifyApiKeyDetailed,
  isGloballyEnabled: () => isApiKeyAccessGloballyEnabled(),
  isEnabledForOrganization: isApiKeyAccessEnabledForOrganization,
  auditDenied: auditDeniedDefault,
  rateLimit: DEFAULT_RATE_LIMIT,
  now: () => Date.now(),
};

function extractRawKey(req: Request): string | null {
  const header = req.headers['x-api-key'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer bhk_')) return auth.slice('Bearer '.length).trim();
  return null;
}

interface WindowBucket {
  resetTime: number;
  count: number;
}

// Janela fixa em memória por processo — mesmo limite do TenantRateLimiter
// existente (multi-instância exigiria store compartilhado, ex. Redis do
// rateLimiters.ts; registrado como ressalva, não bloqueia o piloto).
const rateLimitBuckets = new Map<string, WindowBucket>();

function consumeRateLimit(
  bucketKey: string,
  max: number,
  windowMs: number,
  now: number,
): { allowed: boolean; retryAfterSeconds: number } {
  let bucket = rateLimitBuckets.get(bucketKey);
  if (!bucket || now >= bucket.resetTime) {
    bucket = { resetTime: now + windowMs, count: 0 };
    rateLimitBuckets.set(bucketKey, bucket);
  }
  bucket.count++;
  return {
    allowed: bucket.count <= max,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetTime - now) / 1000)),
  };
}

/** Só para testes: limpa as janelas de rate limit em memória. */
export function resetApiKeyRateLimitForTests(): void {
  rateLimitBuckets.clear();
}

export function apiKeyAuth(requiredScope?: ApiKeyScope, depsOverride?: Partial<ApiKeyAuthDeps>) {
  const deps: ApiKeyAuthDeps = { ...defaultDeps, ...depsOverride };
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const route = `${req.method} ${req.baseUrl || ''}${req.path}`;
    const deny = async (
      status: number,
      error: string,
      audit?: { apiKeyId: string; organizationId: string; reason: string },
    ): Promise<void> => {
      logger.warn(
        { route, status, reason: audit?.reason, apiKeyId: audit?.apiKeyId, scope: requiredScope },
        'Acesso por API key negado',
      );
      if (audit) {
        // Auditoria é best-effort aqui: falha ao gravar não muda a negação.
        await deps
          .auditDenied({
            apiKeyId: audit.apiKeyId,
            organizationId: audit.organizationId,
            reason: audit.reason,
            requiredScope,
            route,
            status,
            ipAddress: req.ip,
          })
          .catch(() => undefined);
      }
      // Shape de erro é do handler global (envelope RFC 7807 da casa);
      // aqui só status + mensagem genérica, sem vazar o motivo interno.
      next(new AppError(error, status));
    };

    // 1. Kill switch global: nega sem nem verificar a chave (não vaza validade).
    if (!deps.isGloballyEnabled()) {
      await deny(403, 'Acesso por API key desativado.');
      return;
    }

    const rawKey = extractRawKey(req);
    if (!rawKey) {
      await deny(401, 'API key ausente.');
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'API key ausente.',
        retryable: false,
      });
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', error: 'API key ausente.', retryable: false });
      return;
    }

    // 2. Chave existente, não revogada, não expirada.
    const verification = await requestContext.run({ bypassRls: true }, () => deps.verify(rawKey));
    const key = verification.key;
    if (!key) {
      await deny(
        401,
        'API key inválida, revogada ou expirada.',
        verification.deniedKey
          ? {
              apiKeyId: verification.deniedKey.id,
              organizationId: verification.deniedKey.organizationId,
              reason: verification.denialReason ?? 'invalid',
            }
          : undefined,
      );
      return;
    }

    // 3. Habilitação por organização (flag default desligada).
    if (!(await deps.isEnabledForOrganization(key.organizationId))) {
      await deny(403, 'Acesso por API key não habilitado para esta organização.', {
        apiKeyId: key.id,
        organizationId: key.organizationId,
        reason: 'organization_not_enabled',
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'API key inválida, revogada ou expirada.',
        retryable: false,
      });
    if (requiredScope && !apiKeyMatchesScope(key, requiredScope)) {
      logger.warn({ apiKeyId: key.id, scope: requiredScope }, 'API key sem escopo suficiente');
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'API key sem permissão para este recurso.',
        retryable: false,
      });
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', error: 'API key inválida, revogada ou expirada.', retryable: false });
    if (requiredScope && !apiKeyMatchesScope(key, requiredScope)) {
      logger.warn({ apiKeyId: key.id, scope: requiredScope }, 'API key sem escopo suficiente');
      res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'API key sem permissão para este recurso.', retryable: false });
      return;
    }

    // 4. Escopo explícito. Fail-closed também em runtime: escopo exigido fora
    // do catálogo (erro de montagem) nega em vez de abrir a rota.
    if (
      requiredScope &&
      (!isGrantableApiKeyScope(requiredScope) || !apiKeyMatchesScope(key, requiredScope))
    ) {
      await deny(403, 'API key sem permissão para este recurso.', {
        apiKeyId: key.id,
        organizationId: key.organizationId,
        reason: 'insufficient_scope',
      });
      return;
    }

    // 5. Rate limit por chave e por organização.
    const now = deps.now();
    const perKey = consumeRateLimit(
      `key:${key.id}`,
      deps.rateLimit.maxPerKey,
      deps.rateLimit.windowMs,
      now,
    );
    const perOrg = consumeRateLimit(
      `org:${key.organizationId}`,
      deps.rateLimit.maxPerOrganization,
      deps.rateLimit.windowMs,
      now,
    );
    if (!perKey.allowed || !perOrg.allowed) {
      const retryAfterSeconds = Math.max(perKey.retryAfterSeconds, perOrg.retryAfterSeconds);
      logger.warn(
        { route, apiKeyId: key.id, organizationId: key.organizationId },
        'Rate limit de API key excedido',
      );
      res.setHeader('Retry-After', retryAfterSeconds);
      next(
        new AppError('Muitas requisições. Tente novamente mais tarde.', 429, {
          retryAfterSeconds,
        }),
      );
      return;
    }

    const authReq = req as unknown as AuthRequest;
    authReq.user = {
      id: `apikey:${key.id}`,
      email: '',
      role: 'API',
      organizationId: key.organizationId,
    };
    next();
  };
}

/**
 * Escopo por método no mesmo mount (L4): leitura e escrita do mesmo recurso
 * exigem escopos distintos (leads:read ≠ leads:write). Método sem escopo
 * mapeado não é montado — 404 sem verificar chave, fail-closed por
 * construção (DELETE/export/etc. seguem fora da superfície v1).
 */
export function apiKeyAuthByMethod(
  scopesByMethod: Partial<Record<string, ApiKeyScope>>,
  depsOverride?: Partial<ApiKeyAuthDeps>,
) {
  const handlers = new Map(
    Object.entries(scopesByMethod).map(([method, scope]) => [
      method.toUpperCase(),
      apiKeyAuth(scope, depsOverride),
    ]),
  );
  return (req: Request, res: Response, next: NextFunction): void => {
    const handler = handlers.get(req.method.toUpperCase());
    if (!handler) {
      next(new AppError('Rota não encontrada.', 404));
      return;
    }
    void handler(req, res, next);
  };
}

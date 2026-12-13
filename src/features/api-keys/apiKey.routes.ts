// src/features/api-keys/apiKey.routes.ts
//
// CRUD de API keys do tenant (DEM-20261113-002 / MEL-07).
// Montado com authenticateToken + requireTenant + requireRole(['ADMIN']).
// A chave bruta só é retornada na resposta do POST — depois disso, irrecuperável.

import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { AuditService } from '../../lib/audit/audit.service.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import {
  API_KEY_SCOPES,
  InvalidApiKeyScopeError,
  summarizeLegacyApiKeys,
} from './apiKey.scopes.js';
import {
  API_KEY_AUDIT_ACTIONS,
  API_KEY_AUDIT_DEFAULT_LIMIT,
  API_KEY_AUDIT_MAX_LIMIT,
  listApiKeyAuditEvents,
} from './apiKey.audit.js';
import { createApiKey, listApiKeys, revokeApiKey } from './apiKey.service.js';
import { getApiKeyActivationStatus } from './apiKey.status.js';

const router = Router();

// Escopos explícitos do catálogo, ao menos um: sem default vazio e sem
// curinga (lote A3). Escopo desconhecido/reservado falha na validação → 400.
export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1)
    .max(API_KEY_SCOPES.length)
    .transform((scopes) => [...new Set(scopes)]),
  expiresInDays: z.number().int().positive().max(3650).nullish(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as AuthRequest).user;
    const keys = await listApiKeys(user.organizationId);
    // Resumo só da org da sessão (listApiKeys já escopa por organizationId):
    // ADMIN vê quantas chaves legadas inertes precisa revogar/recriar.
    res.json({ success: true, keys, legacySummary: summarizeLegacyApiKeys(keys) });
  } catch (error) {
    next(error);
  }
});

// Somente leitura: estado das travas + catálogo de escopos + resumo legado,
// só da org da sessão. Não liga nada — ativação é decisão/lote separado; a
// flag por org é administrada em /api/feature-flags. Declarada antes de
// DELETE /:id para nunca ser capturada como id.
router.get('/activation-status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as AuthRequest).user;
    const activation = await getApiKeyActivationStatus(user.organizationId);
    res.json({ success: true, activation });
  } catch (error) {
    next(error);
  }
});

// Trilha de auditoria apiKey da org (somente leitura, ADMIN): emissão,
// revogação, negações e escritas via chave, paginada com teto. O motivo
// interno da negação aparece só aqui, para ADMIN autenticado da org — o
// cliente da API v1 continua recebendo 401/403 indistinguível. Declarada
// antes de DELETE /:id para nunca ser capturada como id.
const auditEventsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(API_KEY_AUDIT_MAX_LIMIT)
    .default(API_KEY_AUDIT_DEFAULT_LIMIT),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  action: z.enum(API_KEY_AUDIT_ACTIONS).optional(),
  apiKeyId: z.string().trim().min(1).max(100).optional(),
});

router.get('/audit-events', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as AuthRequest).user;
    const parsed = auditEventsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res
        .status(400)
        .json({ success: false, error: 'Query inválida.', issues: parsed.error.issues });
      return;
    }
    const { limit, offset } = parsed.data;
    const { events, total } = await listApiKeyAuditEvents(user.organizationId, parsed.data);
    res.json({
      success: true,
      events,
      pagination: { limit, offset, total, hasMore: offset + events.length < total },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as AuthRequest).user;
    const parsed = createApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ success: false, error: 'Payload inválido.', issues: parsed.error.issues });
      return;
    }
    const { key, rawKey } = await createApiKey({
      organizationId: user.organizationId,
      createdByUserId: user.id,
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      expiresInDays: parsed.data.expiresInDays ?? null,
    });
    // APIKey não está em AUDITABLE_MODELS — a trilha de emissão de credencial de acesso é
    // registrada explicitamente (MEL-10). Nunca logar rawKey/keyHash aqui.
    await AuditService.log({
      action: 'API_KEY_CREATED',
      entity: 'APIKey',
      entityId: key.id,
      actorId: user.id,
      tenantId: user.organizationId,
      ipAddress: req.ip,
      afterState: { name: key.name, scopes: key.scopes },
    });
    res.status(201).json({ success: true, key, rawKey });
  } catch (error) {
    if (error instanceof InvalidApiKeyScopeError) {
      res.status(400).json({ success: false, error: error.message });
      return;
    }
    next(error);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as AuthRequest).user;
    const revoked = await revokeApiKey(user.organizationId, String(req.params.id));
    if (!revoked) {
      res.status(404).json({ success: false, error: 'API key não encontrada ou já revogada.' });
      return;
    }
    await AuditService.log({
      action: 'API_KEY_REVOKED',
      entity: 'APIKey',
      entityId: String(req.params.id),
      actorId: user.id,
      tenantId: user.organizationId,
      ipAddress: req.ip,
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export const apiKeyRoutes = router;

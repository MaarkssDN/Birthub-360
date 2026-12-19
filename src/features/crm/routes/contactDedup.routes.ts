/**
 * Rotas dedup de contato (Jade 48, fatia 1b passo 5 — Hugo 22).
 * ADMIN/GESTOR; organização e ator vêm sempre da sessão (requireTenant no
 * bootstrap), nunca do payload. Contrato OpenAPI é da Zara 21.
 */
import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { auditAccessMiddleware } from '../../../lib/security/auditLog.middleware.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import {
  DedupExecutorError,
  executeContactMerge,
  ignoreContactGroup,
  previewContactDuplicates,
  revertContactMerge,
} from '../deduplication/contactDedupExecutor.js';

export interface ContactDedupDeps {
  preview: typeof previewContactDuplicates;
  merge: typeof executeContactMerge;
  revert: typeof revertContactMerge;
  ignore: typeof ignoreContactGroup;
}

const defaultDeps: ContactDedupDeps = {
  preview: previewContactDuplicates,
  merge: executeContactMerge,
  revert: revertContactMerge,
  ignore: ignoreContactGroup,
};

const mergeBody = z.object({
  survivorId: z.string().min(1),
  duplicateId: z.string().min(1),
  idempotencyKey: z.string().min(1).max(200),
  expectedUpdatedAt: z.object({
    survivor: z.string().min(1),
    duplicate: z.string().min(1),
  }),
  reasons: z.array(z.string()).max(20).optional(),
});

const ignoreBody = z.object({
  memberIds: z.array(z.string().min(1)).min(2).max(100),
  strongKeys: z.array(z.string().min(1)).min(1).max(20),
  reason: z.string().max(500).optional(),
});

const ERROR_STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  SELF_MERGE: 422,
  PLAN_STALE: 409,
  ALREADY_DELETED: 409,
  CROSS_COMPANY_DECISION_MAKER: 409,
  CROSS_TENANT_RELATION: 409,
  NOT_REVERTIBLE: 409,
  REVERT_WINDOW_EXPIRED: 409,
  SNAPSHOT_PURGED: 409,
};

function sendExecutorError(res: Response, err: unknown): boolean {
  if (!(err instanceof DedupExecutorError)) return false;
  const status = ERROR_STATUS[err.code] ?? 409;
  res.status(status).json({ success: false, error: err.message, code: err.code });
  return true;
}

export function createContactDedupRouter(deps: ContactDedupDeps = defaultDeps): Router {
  const router = Router();
  const managementRoles = requireRole(['ADMIN', 'GESTOR']);
  const orgOf = (req: Request) => (req as AuthRequest).user.organizationId;
  const actorOf = (req: Request) => (req as AuthRequest).user.id;

  router.get('/preview', managementRoles, async (req, res, next) => {
    try {
      const limitRaw = Number(req.query.limit);
      const limit =
        Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 5000) : undefined;
      const result = await deps.preview(orgOf(req), { limit });
      res.json({ success: true, data: result });
    } catch (err) {
      if (!sendExecutorError(res, err)) next(err);
    }
  });

  router.post(
    '/merge',
    managementRoles,
    auditAccessMiddleware('Contact'),
    async (req, res, next) => {
      const parsed = mergeBody.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ success: false, error: 'Payload inválido', code: 'VALIDATION_ERROR' });
        return;
      }
      try {
        const journal = await deps.merge({
          ...parsed.data,
          reasons: parsed.data.reasons as never,
          organizationId: orgOf(req),
          actorId: actorOf(req),
        });
        res.json({ success: true, data: journal });
      } catch (err) {
        if (!sendExecutorError(res, err)) next(err);
      }
    },
  );

  router.post(
    '/journals/:journalId/revert',
    managementRoles,
    auditAccessMiddleware('Contact'),
    async (req, res, next) => {
      try {
        const journal = await deps.revert({
          organizationId: orgOf(req),
          journalId: String(req.params.journalId),
          actorId: actorOf(req),
        });
        res.json({ success: true, data: journal });
      } catch (err) {
        if (!sendExecutorError(res, err)) next(err);
      }
    },
  );

  router.post('/ignore', managementRoles, async (req, res, next) => {
    const parsed = ignoreBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Payload inválido', code: 'VALIDATION_ERROR' });
      return;
    }
    try {
      const ignore = await deps.ignore({
        ...parsed.data,
        organizationId: orgOf(req),
        actorId: actorOf(req),
      });
      res.json({ success: true, data: ignore });
    } catch (err) {
      if (!sendExecutorError(res, err)) next(err);
    }
  });

  return router;
}

export const contactDedupRoutes = createContactDedupRouter();

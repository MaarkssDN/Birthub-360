import { type NextFunction, type Request, type Response, Router } from 'express';
import type { z } from 'zod';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { migrateProgressSchema, putProgressSchema } from './onboardingProgress.schema.js';
import {
  OnboardingProgressService,
  ProgressVersionConflictError,
} from './onboardingProgress.service.js';
import { prismaOnboardingProgressRepository } from './PrismaOnboardingProgressRepository.js';

/**
 * Rotas do progresso de onboarding no servidor (B2-17, fase 1).
 * Montagem (bootstrap/routes.ts): authenticateToken + requireTenant +
 * idempotencyKeyMiddleware — 401/403 vêm dos middlewares; aqui só 409/422/200.
 * organizationId/userId/role vêm sempre da sessão, nunca do corpo/query.
 */

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    // 422 no formato da casa (desenho §5), com issues — sem deixar o ZodError
    // cair no handler global, que responderia 400.
    throw new AppError('Dados de progresso inválidos.', 422, parsed.error.issues);
  }
  return parsed.data;
}

export function createOnboardingProgressRoutes(service: OnboardingProgressService): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const progress = await service.getProgress(organizationId, userId);
      res.json({ success: true, progress });
    } catch (error) {
      next(error);
    }
  });

  router.put('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId, role } = (req as AuthRequest).user;
      const input = parseBody(putProgressSchema, req.body);
      const progress = await service.putProgress(organizationId, userId, role, input);
      res.json({ success: true, progress });
    } catch (error) {
      if (error instanceof ProgressVersionConflictError) {
        res.status(409).json({
          success: false,
          error: 'progress_version_conflict',
          current: error.current,
        });
        return;
      }
      next(error);
    }
  });

  router.post(
    '/migrate',
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { organizationId, id: userId, role } = (req as AuthRequest).user;
        const input = parseBody(migrateProgressSchema, req.body);
        const progress = await service.migrateProgress(organizationId, userId, role, input);
        res.json({ success: true, progress });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const progress = await service.deleteProgress(organizationId, userId);
      res.json({ success: true, progress });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export const onboardingProgressRoutes = createOnboardingProgressRoutes(
  new OnboardingProgressService(prismaOnboardingProgressRepository),
);

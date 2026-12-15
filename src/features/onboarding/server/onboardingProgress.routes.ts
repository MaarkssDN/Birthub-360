import { type NextFunction, type Request, type Response, Router } from 'express';
import type { FeatureFlagsUseCases } from '../../feature-flags/application/FeatureFlagsUseCases.js';
import { container } from '../../../shared/di/container.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { OnboardingProgressError, type OnboardingProgressState } from './onboardingProgress.js';
import { OnboardingProgressService } from './onboardingProgress.service.js';
import { settingOnboardingProgressRepository } from './SettingOnboardingProgressRepository.js';

/**
 * Montado em /api/onboarding/progress (authenticateToken + requireTenant em
 * bootstrap/routes.ts). B2-17: fatia desligada por padrão — com a flag
 * ONBOARDING_SERVER_PROGRESS_ENABLED desligada para a organização, GET/PUT
 * respondem 404 e nada é lido nem gravado. Organização e usuário vêm sempre
 * da sessão; o corpo nunca escolhe de quem é o progresso.
 */
const router = Router();

function createService(): OnboardingProgressService {
  return new OnboardingProgressService(
    settingOnboardingProgressRepository,
    (flagKey, organizationId) =>
      container
        .resolve<FeatureFlagsUseCases>('FeatureFlagsUseCases')
        .isEnabled(flagKey, organizationId),
  );
}

function handle(fn: (authReq: AuthRequest, req: Request) => Promise<OnboardingProgressState>) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await fn(req as AuthRequest, req);
      res.json({ success: true, data });
    } catch (error) {
      if (error instanceof OnboardingProgressError) {
        res.status(error.statusCode).json({ success: false, error: error.message });
        return;
      }
      next(error);
    }
  };
}

router.get(
  '/',
  handle((authReq) => createService().get(authReq.user.organizationId, authReq.user.id)),
);

router.put(
  '/',
  handle((authReq, req) =>
    createService().save(authReq.user.organizationId, authReq.user.id, req.body),
  ),
);

export const onboardingProgressRoutes = router;

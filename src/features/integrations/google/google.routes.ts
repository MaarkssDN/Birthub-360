import { type NextFunction, type Request, type Response, Router } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import {
  disconnectGoogle,
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  getGoogleAuthUrl,
  getGoogleStatus,
  getUpcomingCalendarEvents,
  processGoogleCallback,
  verifyState,
} from './google.service.js';

const router = Router();

// URL real de consentimento OAuth do Google (Gmail + Calendar) para a organização autenticada.
router.get('/auth-url', (req: Request, res: Response, next: NextFunction): void => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const url = getGoogleAuthUrl(organizationId);
    res.json({ success: true, data: { url } });
  } catch (error: any) {
    if (error instanceof GoogleNotConfiguredError) {
      // 409 (não 5xx): OAuth do Google não configurado neste ambiente é estado do servidor que
      // conflita com a ação pedida; documentado em docs/openapi.yaml (Conflict).
      res.status(409).json({ success: false, error: error.message });
      return;
    }
    next(error);
  }
});

// Callback do Google — chegada via navegação do próprio navegador do usuário (mesma sessão
// autenticada que iniciou o /auth-url), então redireciona de volta para a tela de Integrações
// em vez de devolver JSON cru.
router.get('/callback', async (req: Request, res: Response): Promise<void> => {
  const { organizationId } = (req as AuthRequest).user;
  const redirectBack = (status: 'connected' | 'error', message?: string): void => {
    const params = new URLSearchParams({ google: status, ...(message ? { message } : {}) });
    res.redirect(`/app?${params.toString()}`);
  };

  try {
    // Valores do usuário só são normalizados (string ou ''); a verificação do state é SEMPRE
    // executada, nunca pulada por uma condição sobre a própria entrada (CodeQL: bypass de checagem).
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const stateIsValid = verifyState(state, organizationId);
    if (!stateIsValid || !code) {
      redirectBack(
        'error',
        !code || !state
          ? 'Parâmetros ausentes no retorno do Google.'
          : 'Não foi possível validar o retorno do Google (state inválido).',
      );
      return;
    }

    await processGoogleCallback(organizationId, code);
    redirectBack('connected');
  } catch (error: any) {
    redirectBack(
      'error',
      error instanceof Error ? error.message : 'Falha ao conectar com o Google.',
    );
  }
});

router.get('/status', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const status = await getGoogleStatus(organizationId);
    res.json({ success: true, data: status });
  } catch (error: any) {
    next(error);
  }
});

router.post(
  '/disconnect',
  requireRole(['ADMIN', 'GESTOR']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      await disconnectGoogle(organizationId);
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  },
);

// Próximos eventos reais do Google Calendar da conta conectada.
router.get(
  '/calendar/upcoming',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const events = await getUpcomingCalendarEvents(organizationId);
      res.json({ success: true, data: events });
    } catch (error: any) {
      if (error instanceof GoogleNotConnectedError) {
        res.status(409).json({ success: false, error: error.message });
        return;
      }
      next(error);
    }
  },
);

export const googleRoutes = router;

import { type NextFunction, type Request, type Response, Router } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import {
  completeGoogleCallback,
  disconnectGoogle,
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  getGoogleAuthUrl,
  getCalendarEvent,
  getGoogleStatus,
  getUpcomingCalendarEvents,
} from './google.service.js';

const router = Router();

// URL real de consentimento OAuth do Google (Gmail + Calendar) para a organização autenticada.
// AUDIT-CALENDARIO-20261215: conectar/substituir a credencial Google da organização é ação de
// gestão (mesma régua do /disconnect abaixo) — sem isto, qualquer papel autenticado podia trocar
// a conta conectada do tenant inteiro via /auth-url + /callback.
router.get('/auth-url', requireRole(['ADMIN', 'GESTOR']), (req: Request, res: Response, next: NextFunction): void => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const url = getGoogleAuthUrl(organizationId, userId);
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
router.get('/callback', requireRole(['ADMIN', 'GESTOR']), async (req: Request, res: Response): Promise<void> => {
  const { organizationId, id: userId } = (req as AuthRequest).user;
  const redirectBack = (status: 'connected' | 'error', message?: string): void => {
    const params = new URLSearchParams({ google: status, ...(message ? { message } : {}) });
    res.redirect(`/app?${params.toString()}`);
  };

  try {
    // Validação de code/state (incl. a prova HMAC do state) vive no serviço: a rota não decide
    // nada com base em entrada do usuário (CodeQL js/user-controlled-bypass).
    await completeGoogleCallback(organizationId, userId, req.query.code, req.query.state);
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

// Reconsulta um evento (recuperar Meet 'pending', conferir status) — tenant da sessão.
router.get(
  '/calendar/events/:eventId',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const event = await getCalendarEvent(organizationId, String(req.params.eventId ?? ''));
      res.json({ success: true, data: event });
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

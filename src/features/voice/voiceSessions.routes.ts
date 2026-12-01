import { type Request, type Response, Router } from 'express';
import { type AuditAction, AuditService } from '../../lib/audit/audit.service.js';
import { hasRequiredRole } from '../../lib/auth/authorization.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { sseService } from '../notifications/sse.service.js';

const router = Router();

/**
 * Stream SSE de telemetria e eventos de intervenção para uma sessão de voz ativa.
 * Isolado por organizationId (req.user) + sessionId (ADR-011).
 */
router.get('/:id/telemetry', (req: Request, res: Response): void => {
  const { organizationId } = (req as AuthRequest).user;
  const sessionId = routeParam(req.params.id, 'id');
  sseService.addVoiceSessionClient(req, res, organizationId, sessionId);
});

/**
 * Dispara intervenção de supervisor numa sessão de voz ativa.
 * Exige papel ADMIN/GESTOR (ou permissão explícita `supervision:intervene`) e grava trilha de auditoria.
 */
router.post('/:id/intervene', async (req: Request, res: Response): Promise<void> => {
  const authUser = (req as AuthRequest).user as AuthRequest['user'] & {
    permissions?: string[];
  };
  const canIntervene =
    authUser.permissions?.includes('supervision:intervene') ||
    hasRequiredRole(authUser.role, ['ADMIN', 'GESTOR']);

  if (!canIntervene) {
    res.status(403).json({
      success: false,
      error:
        'Permissão supervision:intervene (ADMIN ou GESTOR) necessária para intervir na chamada.',
    });
    return;
  }

  const sessionId = routeParam(req.params.id, 'id');
  const at = Date.now();
  const payload = {
    sessionId,
    by: authUser.email,
    userId: authUser.id,
    at,
  };

  await AuditService.log({
    action: 'AGENT_EXECUTED' as AuditAction,
    entity: 'VoiceSession',
    entityId: sessionId,
    organizationId: authUser.organizationId,
    userId: authUser.id,
    afterState: payload,
  });

  sseService.publishVoiceSessionIntervention(authUser.organizationId, sessionId, payload);

  res.status(200).json({
    success: true,
    data: payload,
  });
});

export default router;
